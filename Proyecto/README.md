# API de actividades e inscripciones

Prueba técnica: backend con NestJS, TypeScript y SQL Server.

## Cómo ejecutar

### Con Docker (recomendado)

```bash
docker compose up --build
```

La API queda en http://localhost:3000 y Swagger en http://localhost:3000/docs.
Al arrancar, el contenedor crea la base de datos, aplica las migraciones y carga los datos de prueba.

### En local

Requiere Node 20 y un SQL Server accesible (por ejemplo `docker compose up db`).

```bash
cp .env.example .env
npm install
npm run db:setup    # crea la base, aplica migraciones y carga el seed
npm run start:dev
```

## Datos de prueba

Contraseña de todos los usuarios: `Password123!`

| Rol | Correo |
|---|---|
| ORGANIZER (Deportes) | organizador.deportes@demo.edu |
| ORGANIZER (Cultura) | organizador.cultura@demo.edu |
| PARTICIPANT | participante1@demo.edu, participante2@demo.edu, participante3@demo.edu |

El seed también crea tres actividades pensadas para probar las reglas: un torneo con cupo amplio, un taller con cupo de 2 (para probar cupo lleno y concurrencia) y un concierto con la inscripción ya cerrada y por debajo del mínimo (para probar la evaluación del mínimo).

## Decisiones técnicas

- **Tablas y columnas**: tablas en plural y PascalCase (`Users`, `Activities`) y columnas en camelCase. Los diagramas usan los nombres singulares de las entidades.
- **Requisitos de la actividad**: columna JSON (`NVARCHAR(MAX)` con `CHECK (ISJSON(...) = 1)`) en lugar de una tabla aparte.
- **Cupos**: contador `Enrolled` con `CHECK (Enrolled <= Capacity)`, modificado con `UPDATE` atómico.
- **Inscripción doble**: índice único filtrado sobre `(userId, activityId)` donde `status = 'ACTIVE'`.
- **Migraciones**: SQL explícito en `src/database/migrations`, `synchronize` desactivado.

## Autenticación

| Endpoint | Descripción |
|---|---|
| `POST /auth/register` | Crea una cuenta. Siempre con rol PARTICIPANT |
| `POST /auth/login` | Devuelve `accessToken` (JWT) y el usuario. Máximo 5 intentos por minuto |
| `GET /auth/me` | Perfil de la sesión. Requiere `Authorization: Bearer <token>` |

- Contraseñas con bcrypt (10 rondas). Mínimo 8 caracteres, con letra y número.
- El mensaje de error del login es el mismo para correo inexistente y contraseña incorrecta.
- Roles: `JwtAuthGuard` valida el token y `RolesGuard` con `@Roles(...)` restringe por rol.
- Supuesto: los organizadores no se auto-registran (eso permitiría que cualquiera se otorgue ese rol); los crea la institución, aquí mediante el seed.

## Inscripción: `POST /activities/{id}/registrations`

Inscribe al usuario del token. Requiere JWT. Todo ocurre en una transacción.

| Caso | Respuesta |
|---|---|
| Inscripción creada | 201 con `id`, `activityId`, `userId`, `status`, `createdAt` |
| Id no numérico | 400 |
| Sin token o token inválido | 401 |
| La actividad no existe | 404 `ACTIVITY_NOT_FOUND` |
| Ya tiene una inscripción activa | 409 `ALREADY_REGISTERED` |
| No quedan cupos | 409 `ACTIVITY_FULL` |
| Actividad cancelada | 422 `ACTIVITY_CANCELED` |
| Inscripción aún no abre | 422 `REGISTRATION_NOT_OPEN` |
| Inscripción ya cerró | 422 `REGISTRATION_CLOSED` |
| Demasiadas peticiones | 429 |

Cómo se evita el sobrecupo bajo concurrencia: el cupo se reserva con un único `UPDATE` cuya condición (`enrolled < capacity`, estado abierto y ventana vigente) está en el `WHERE`. SQL Server serializa las peticiones sobre la fila, así que solo gana quien encuentra cupo; el `CHECK (enrolled <= capacity)` respalda la regla en la base. La doble inscripción la impide el índice único filtrado, también ante peticiones simultáneas del mismo usuario. Si falla cualquier paso, la transacción revierte el cupo reservado.

## Pruebas

```bash
npm test
```

### Prueba de concurrencia contra la base real

1. En el `.env` pon `THROTTLE_ENABLED=false` y reinicia la API (el script inicia sesión con muchos usuarios).
2. Con la base recién sembrada, ejecuta:

```bash
npm run test:concurrency
# o con parámetros: node scripts/concurrency-test.mjs http://localhost:3000 2 1 20
```

Con la actividad 2 (cupo 2) y 20 usuarios, debe haber exactamente 2 inscripciones exitosas y 18 respuestas `ACTIVITY_FULL`. Con un solo usuario y 5 peticiones simultáneas, 1 exitosa y 4 `ALREADY_REGISTERED`.

Los escenarios 3 y 4 cubren la cancelación: 5 cancelaciones simultáneas de la misma inscripción dan 1 `204` y 4 `REGISTRATION_ALREADY_CANCELED`; y cuando un inscrito cancela, exactamente 1 de los 18 que esperaban toma el cupo liberado (el resto recibe `ACTIVITY_FULL`).

Para repetir la prueba, deja la actividad 2 limpia:

```sql
DELETE FROM Registrations WHERE activityId = 2;
UPDATE Activities SET enrolled = 0 WHERE id = 2;
```
(Para repetir los escenarios 2 y 3, haz lo mismo con la actividad 1.)

## Cancelación: `DELETE /registrations/{id}`

Cancela una inscripción y libera el cupo. Requiere JWT. Responde `204` sin cuerpo.

| Caso | Respuesta |
|---|---|
| Cancelada correctamente | 204 |
| Sin token o token inválido | 401 |
| No es el dueño ni organizador de la unidad de la actividad | 403 `FORBIDDEN_REGISTRATION` |
| La inscripción no existe | 404 `REGISTRATION_NOT_FOUND` |
| Ya estaba cancelada (incluye cancelaciones simultáneas) | 409 `REGISTRATION_ALREADY_CANCELED` |
| La actividad ya comenzó | 422 `ACTIVITY_ALREADY_STARTED` |

Decisiones:
- **No se borra la inscripción:** queda como `CANCELED` con `canceledAt`, para conservar el historial. El índice único filtrado solo cubre las `ACTIVE`, así que la persona puede volver a inscribirse.
- **El cupo se libera una sola vez:** el `UPDATE` de la inscripción lleva `status = 'ACTIVE'` en el `WHERE`. Si dos cancelaciones llegan a la vez, solo una afecta la fila; la otra recibe 409 y no ejecuta el decremento de `enrolled`. Todo va en una transacción.
- **Permisos:** el dueño, o un organizador cuya unidad coincide con la de la actividad.
- **Se puede cancelar hasta que la actividad comienza**, aunque la ventana de inscripción ya haya cerrado.
- **Sin lista de espera:** al liberarse el cupo, otra persona puede inscribirse normalmente. Promover automáticamente a un siguiente en una lista de espera queda como mejora.

## Pendiente

La API de evaluar el mínimo (`evaluate-minimum`), frontend y justificación de la selección.
