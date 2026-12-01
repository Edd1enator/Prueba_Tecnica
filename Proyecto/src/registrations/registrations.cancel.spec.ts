import { HttpException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Activity } from '../activities/activity.entity';
import { AuthUser } from '../auth/auth.types';
import { ActivityStatus, RegistrationStatus, Role } from '../common/enums';
import { ErrorCode } from '../common/errors';
import { Registration } from './registration.entity';
import { RegistrationsService } from './registrations.service';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;

const owner: AuthUser = { id: 7, email: 'p1@demo.edu', role: Role.PARTICIPANT, orgUnitId: null };
const stranger: AuthUser = { id: 8, email: 'p2@demo.edu', role: Role.PARTICIPANT, orgUnitId: null };
const unitOrganizer: AuthUser = { id: 1, email: 'o@demo.edu', role: Role.ORGANIZER, orgUnitId: 3 };
const otherOrganizer: AuthUser = { id: 2, email: 'o2@demo.edu', role: Role.ORGANIZER, orgUnitId: 4 };

const buildRegistration = (o: Partial<Registration> = {}): Registration =>
  ({ id: 15, userId: 7, activityId: 2, status: RegistrationStatus.ACTIVE, ...o }) as Registration;

const buildActivity = (o: Partial<Activity> = {}): Activity =>
  ({
    id: 2,
    orgUnitId: 3,
    status: ActivityStatus.OPEN,
    startsAt: new Date(NOW.getTime() + 48 * HOUR),
    ...o,
  }) as Activity;

/** EntityManager falso. `canceledRows` simula cuántas filas afectó el UPDATE de la inscripción. */
const buildEm = (c: {
  registration?: Registration | null;
  activity?: Activity | null;
  canceledRows?: number;
}) => {
  const findOne = jest.fn(async (entity: unknown) => {
    if (entity === Registration) {
      return c.registration === undefined ? buildRegistration() : c.registration;
    }
    return c.activity === undefined ? buildActivity() : c.activity;
  });
  const query = jest.fn(async (sql: string, _params?: unknown[]) =>
    sql.includes('UPDATE Registrations')
      ? Array.from({ length: c.canceledRows ?? 1 }, () => ({ id: 15 }))
      : [{ id: 2 }],
  );
  return { findOne, query };
};

const buildService = (em: ReturnType<typeof buildEm>) =>
  new RegistrationsService({
    transaction: jest.fn((cb: (m: unknown) => unknown) => cb(em)),
  } as unknown as DataSource);

const expectError = async (p: Promise<unknown>, status: number, code: ErrorCode) => {
  const error = (await p.catch((e) => e)) as HttpException;
  expect(error).toBeInstanceOf(HttpException);
  expect(error.getStatus()).toBe(status);
  expect((error.getResponse() as { code: string }).code).toBe(code);
};

describe('RegistrationsService.cancel', () => {
  it('el dueño cancela: marca CANCELED y libera el cupo', async () => {
    const em = buildEm({});
    await expect(buildService(em).cancel(15, owner, NOW)).resolves.toBeUndefined();

    expect(em.query).toHaveBeenCalledTimes(2);
    const [cancelSql, cancelParams] = em.query.mock.calls[0] as [string, unknown[]];
    expect(cancelSql).toContain('UPDATE Registrations');
    expect(cancelSql).toContain('status = @3');
    expect(cancelParams).toEqual([15, RegistrationStatus.CANCELED, NOW, RegistrationStatus.ACTIVE]);

    const [seatSql, seatParams] = em.query.mock.calls[1] as [string, unknown[]];
    expect(seatSql).toContain('SET enrolled = enrolled - 1');
    expect(seatSql).toContain('enrolled > 0');
    expect(seatSql).not.toContain('rowVersion');
    expect(seatParams).toEqual([2]);
  });

  it('un organizador de la unidad de la actividad puede cancelar', async () => {
    const em = buildEm({});
    await expect(buildService(em).cancel(15, unitOrganizer, NOW)).resolves.toBeUndefined();
    expect(em.query).toHaveBeenCalledTimes(2);
  });

  describe('permisos', () => {
    it('403 si es otro participante', async () => {
      const em = buildEm({});
      await expectError(buildService(em).cancel(15, stranger, NOW), 403, ErrorCode.FORBIDDEN_REGISTRATION);
      expect(em.query).not.toHaveBeenCalled();
    });

    it('403 si es organizador de otra unidad', async () => {
      const em = buildEm({});
      await expectError(buildService(em).cancel(15, otherOrganizer, NOW), 403, ErrorCode.FORBIDDEN_REGISTRATION);
      expect(em.query).not.toHaveBeenCalled();
    });

    it('403 si es organizador sin unidad asignada', async () => {
      const em = buildEm({ activity: buildActivity({ orgUnitId: 3 }) });
      const noUnit: AuthUser = { ...unitOrganizer, orgUnitId: null };
      await expectError(buildService(em).cancel(15, noUnit, NOW), 403, ErrorCode.FORBIDDEN_REGISTRATION);
    });
  });

  describe('validaciones', () => {
    it('404 si la inscripción no existe', async () => {
      const em = buildEm({ registration: null });
      await expectError(buildService(em).cancel(99, owner, NOW), 404, ErrorCode.REGISTRATION_NOT_FOUND);
      expect(em.query).not.toHaveBeenCalled();
    });

    it('409 si ya estaba cancelada, sin liberar el cupo otra vez', async () => {
      const em = buildEm({ registration: buildRegistration({ status: RegistrationStatus.CANCELED }) });
      await expectError(buildService(em).cancel(15, owner, NOW), 409, ErrorCode.REGISTRATION_ALREADY_CANCELED);
      expect(em.query).not.toHaveBeenCalled();
    });

    it('422 si la actividad ya comenzó', async () => {
      const em = buildEm({ activity: buildActivity({ startsAt: new Date(NOW.getTime() - HOUR) }) });
      await expectError(buildService(em).cancel(15, owner, NOW), 422, ErrorCode.ACTIVITY_ALREADY_STARTED);
      expect(em.query).not.toHaveBeenCalled();
    });

    it('permite cancelar aunque la inscripción de la actividad ya haya cerrado, si no ha comenzado', async () => {
      const em = buildEm({
        activity: buildActivity({ status: ActivityStatus.CLOSED }),
      });
      await expect(buildService(em).cancel(15, owner, NOW)).resolves.toBeUndefined();
    });

    it('la comprobación de permisos va antes que la de estado', async () => {
      const em = buildEm({ registration: buildRegistration({ status: RegistrationStatus.CANCELED }) });
      await expectError(buildService(em).cancel(15, stranger, NOW), 403, ErrorCode.FORBIDDEN_REGISTRATION);
    });
  });

  describe('cancelaciones simultáneas', () => {
    it('409 y no libera el cupo si otra petición canceló primero (UPDATE afectó 0 filas)', async () => {
      const em = buildEm({ canceledRows: 0 });
      await expectError(buildService(em).cancel(15, owner, NOW), 409, ErrorCode.REGISTRATION_ALREADY_CANCELED);

      // Solo se intentó el UPDATE de la inscripción; el decremento del cupo nunca se ejecutó.
      expect(em.query).toHaveBeenCalledTimes(1);
      expect((em.query.mock.calls[0] as [string])[0]).toContain('UPDATE Registrations');
    });
  });
});
