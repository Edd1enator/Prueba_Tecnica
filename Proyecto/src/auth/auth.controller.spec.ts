import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import * as bcrypt from 'bcrypt';
import request from 'supertest';
import { Role } from '../common/enums';
import { User } from '../users/user.entity';
import { UsersService } from '../users/users.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

/** Prueba HTTP del flujo de auth con la base de datos reemplazada por un mock. */
describe('AuthController (HTTP)', () => {
  let app: INestApplication;
  const users = {
    existsByEmail: jest.fn(),
    findByEmailWithPassword: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
  };

  const storedUser = {
    id: 7,
    email: 'maria@correo.com',
    passwordHash: bcrypt.hashSync('Segura123', 4),
    fullName: 'María López',
    phone: null,
    role: Role.PARTICIPANT,
    orgUnitId: null,
  } as User;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({ global: true, secret: 'test-secret', signOptions: { expiresIn: '1h' } }),
        ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }]),
      ],
      controllers: [AuthController],
      providers: [AuthService, JwtAuthGuard, { provide: UsersService, useValue: users }],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();
  });

  afterAll(() => app.close());
  beforeEach(() => jest.clearAllMocks());

  describe('POST /auth/register', () => {
    it('400 con mensajes comprensibles si los datos son inválidos', async () => {
      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'no-es-correo', password: 'corta', fullName: '' })
        .expect(400);

      const messages: string[] = res.body.message;
      expect(messages).toEqual(
        expect.arrayContaining([
          'El correo no tiene un formato válido',
          'La contraseña debe tener al menos 8 caracteres',
          'El nombre completo es obligatorio',
        ]),
      );
    });

    it('400 si se intenta enviar un campo no permitido, como el rol', async () => {
      await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'a@b.com', password: 'Segura123', fullName: 'Ana', role: 'ORGANIZER' })
        .expect(400);
    });

    it('201 con el usuario sin hash y correo en minúsculas', async () => {
      users.existsByEmail.mockResolvedValue(false);
      users.create.mockImplementation(async (data) => ({ ...storedUser, ...data, id: 8 }));

      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: '  Maria@Correo.COM ', password: 'Segura123', fullName: ' María López ' })
        .expect(201);

      expect(users.existsByEmail).toHaveBeenCalledWith('maria@correo.com');
      expect(res.body).toMatchObject({ id: 8, email: 'maria@correo.com', role: 'PARTICIPANT' });
      expect(res.body.passwordHash).toBeUndefined();
    });

    it('409 si el correo ya está registrado', async () => {
      users.existsByEmail.mockResolvedValue(true);

      const res = await request(app.getHttpServer())
        .post('/auth/register')
        .send({ email: 'maria@correo.com', password: 'Segura123', fullName: 'María' })
        .expect(409);

      expect(res.body.message).toBe('El correo ya está registrado');
    });
  });

  describe('POST /auth/login y GET /auth/me', () => {
    it('200 con token, y el token abre /auth/me', async () => {
      users.findByEmailWithPassword.mockResolvedValue(storedUser);
      users.findById.mockResolvedValue(storedUser);

      const login = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'maria@correo.com', password: 'Segura123' })
        .expect(200);

      expect(login.body.accessToken).toEqual(expect.any(String));

      const me = await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', `Bearer ${login.body.accessToken}`)
        .expect(200);

      expect(me.body).toMatchObject({ id: 7, email: 'maria@correo.com' });
    });

    it('401 con credenciales incorrectas', async () => {
      users.findByEmailWithPassword.mockResolvedValue(storedUser);

      const res = await request(app.getHttpServer())
        .post('/auth/login')
        .send({ email: 'maria@correo.com', password: 'Incorrecta1' })
        .expect(401);

      expect(res.body.message).toBe('Correo o contraseña incorrectos');
    });

    it('401 en /auth/me sin token o con token alterado', async () => {
      await request(app.getHttpServer()).get('/auth/me').expect(401);
      await request(app.getHttpServer())
        .get('/auth/me')
        .set('Authorization', 'Bearer token.falso.aqui')
        .expect(401);
    });
  });
});
