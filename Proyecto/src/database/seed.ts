import 'dotenv/config';
import * as bcrypt from 'bcrypt';
import { DataSource } from 'typeorm';
import { buildDbOptions } from '../config/database.config';
import { Activity } from '../activities/activity.entity';
import { ActivityType } from '../activity-types/activity-type.entity';
import { ActivityStatus, RegistrationStatus, Role } from '../common/enums';
import { OrgUnit } from '../org-units/org-unit.entity';
import { Registration } from '../registrations/registration.entity';
import { User } from '../users/user.entity';

const DEMO_PASSWORD = 'Password123!';
const DAY = 24 * 60 * 60 * 1000;
const fromNow = (days: number) => new Date(Date.now() + days * DAY);

/** Datos de prueba para ejecutar y defender las APIs sin construir los módulos no elegidos. */
async function main() {
  const ds = await new DataSource(buildDbOptions()).initialize();

  if (await ds.getRepository(OrgUnit).count()) {
    console.log('El seed ya fue aplicado, no se hace nada.');
    await ds.destroy();
    return;
  }

  const [sports, culture, education] = await ds.getRepository(OrgUnit).save([
    { name: 'Deportes', code: 'DEP' },
    { name: 'Cultura', code: 'CUL' },
    { name: 'Educación', code: 'EDU' },
  ]);

  const [sportType, educationType, cultureType] = await ds
    .getRepository(ActivityType)
    .save([{ name: 'Deportiva' }, { name: 'Educativa' }, { name: 'Cultural' }]);

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
  const [organizerSports, organizerCulture, p1, p2, p3] = await ds
    .getRepository(User)
    .save([
      { email: 'organizador.deportes@demo.edu', fullName: 'Org. Deportes', role: Role.ORGANIZER, orgUnitId: sports.id, passwordHash },
      { email: 'organizador.cultura@demo.edu', fullName: 'Org. Cultura', role: Role.ORGANIZER, orgUnitId: culture.id, passwordHash },
      { email: 'participante1@demo.edu', fullName: 'Participante Uno', role: Role.PARTICIPANT, passwordHash },
      { email: 'participante2@demo.edu', fullName: 'Participante Dos', role: Role.PARTICIPANT, passwordHash },
      { email: 'participante3@demo.edu', fullName: 'Participante Tres', role: Role.PARTICIPANT, passwordHash },
    ]);

  const [football, workshop, choir] = await ds.getRepository(Activity).save([
    // Inscripción abierta con cupo amplio.
    {
      orgUnitId: sports.id, typeId: sportType.id, title: 'Torneo de fútbol interno',
      description: 'Torneo entre facultades.', location: 'Cancha principal',
      requirements: { minAge: 18, certificadoMedico: true },
      capacity: 20, minParticipants: 10, enrolled: 0,
      registrationOpensAt: fromNow(-1), registrationClosesAt: fromNow(7), startsAt: fromNow(10),
      status: ActivityStatus.OPEN,
    },
    // Cupo pequeño: sirve para probar ACTIVITY_FULL y la concurrencia.
    {
      orgUnitId: education.id, typeId: educationType.id, title: 'Taller de Python (cupo reducido)',
      description: 'Taller práctico de introducción.', location: 'Laboratorio 3',
      requirements: null,
      capacity: 2, minParticipants: 1, enrolled: 0,
      registrationOpensAt: fromNow(-1), registrationClosesAt: fromNow(5), startsAt: fromNow(6),
      status: ActivityStatus.OPEN,
    },
    // Inscripción ya cerrada y por debajo del mínimo: sirve para probar evaluate-minimum.
    {
      orgUnitId: culture.id, typeId: cultureType.id, title: 'Concierto coral',
      description: 'Presentación del coro institucional.', location: 'Auditorio',
      requirements: null,
      capacity: 30, minParticipants: 5, enrolled: 2,
      registrationOpensAt: fromNow(-10), registrationClosesAt: fromNow(-1), startsAt: fromNow(3),
      status: ActivityStatus.OPEN,
    },
  ]);

  await ds.getRepository(Registration).save([
    { userId: p1.id, activityId: choir.id, status: RegistrationStatus.ACTIVE },
    { userId: p2.id, activityId: choir.id, status: RegistrationStatus.ACTIVE },
  ]);

  console.log('Seed aplicado.');
  console.log(`Usuarios de prueba (contraseña: ${DEMO_PASSWORD}):`);
  for (const u of [organizerSports, organizerCulture, p1, p2, p3]) {
    console.log(`  ${u.role.padEnd(12)} ${u.email}`);
  }
  console.log(`Actividades: #${football.id} fútbol, #${workshop.id} taller (cupo 2), #${choir.id} concierto (bajo el mínimo)`);
  await ds.destroy();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
