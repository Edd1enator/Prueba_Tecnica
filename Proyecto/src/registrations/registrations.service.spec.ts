import { HttpException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Activity } from '../activities/activity.entity';
import { ActivityStatus, RegistrationStatus } from '../common/enums';
import { ErrorCode } from '../common/errors';
import { Registration } from './registration.entity';
import { RegistrationsService } from './registrations.service';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;

const buildActivity = (overrides: Partial<Activity> = {}): Activity =>
  ({
    id: 2,
    capacity: 2,
    enrolled: 0,
    status: ActivityStatus.OPEN,
    registrationOpensAt: new Date(NOW.getTime() - 24 * HOUR),
    registrationClosesAt: new Date(NOW.getTime() + 24 * HOUR),
    startsAt: new Date(NOW.getTime() + 48 * HOUR),
    ...overrides,
  }) as Activity;

/** EntityManager falso: cada prueba define lo que devuelve la "base de datos". */
const buildEm = (config: {
  activity?: Activity | null;
  freshActivity?: Activity | null;
  alreadyRegistered?: boolean;
  seatClaimed?: boolean;
  saveError?: unknown;
}) => {
  const findOne = jest.fn();
  findOne.mockResolvedValueOnce(config.activity === undefined ? buildActivity() : config.activity);
  if (config.freshActivity !== undefined) findOne.mockResolvedValueOnce(config.freshActivity);

  return {
    findOne,
    exists: jest.fn().mockResolvedValue(config.alreadyRegistered ?? false),
    query: jest.fn().mockResolvedValue(config.seatClaimed === false ? [] : [{ id: 2 }]),
    create: jest.fn((_entity: unknown, data: object) => data),
    save: config.saveError
      ? jest.fn().mockRejectedValue(config.saveError)
      : jest.fn(async (data: object) => ({ id: 100, createdAt: NOW, ...data })),
  };
};

const buildService = (em: ReturnType<typeof buildEm>) => {
  const dataSource = {
    transaction: jest.fn((callback: (manager: unknown) => unknown) => callback(em)),
  } as unknown as DataSource;
  return new RegistrationsService(dataSource);
};

const expectError = async (promise: Promise<unknown>, status: number, code: ErrorCode) => {
  const error = (await promise.catch((e) => e)) as HttpException;
  expect(error).toBeInstanceOf(HttpException);
  expect(error.getStatus()).toBe(status);
  expect((error.getResponse() as { code: string }).code).toBe(code);
};

describe('RegistrationsService.register', () => {
  it('reserva el cupo, guarda la inscripción y devuelve ACTIVE', async () => {
    const em = buildEm({});
    const result = await buildService(em).register(7, 2, NOW);

    expect(result).toEqual({
      id: 100,
      activityId: 2,
      userId: 7,
      status: RegistrationStatus.ACTIVE,
      createdAt: NOW,
    });
    expect(em.query).toHaveBeenCalledTimes(1);
  });

  it('reserva el cupo con un UPDATE atómico condicionado, sin tocar rowVersion', async () => {
    const em = buildEm({});
    await buildService(em).register(7, 2, NOW);

    const [sql, params] = em.query.mock.calls[0];
    expect(sql).toContain('SET enrolled = enrolled + 1');
    expect(sql).toContain('enrolled < capacity');
    expect(sql).toContain('registrationClosesAt >');
    expect(sql).not.toContain('rowVersion');
    expect(params).toEqual([2, ActivityStatus.OPEN, NOW]);
  });

  describe('validaciones', () => {
    it('404 si la actividad no existe', async () => {
      const em = buildEm({ activity: null });
      await expectError(buildService(em).register(7, 99, NOW), 404, ErrorCode.ACTIVITY_NOT_FOUND);
      expect(em.query).not.toHaveBeenCalled();
    });

    it('422 si la actividad está cancelada', async () => {
      const em = buildEm({ activity: buildActivity({ status: ActivityStatus.CANCELED }) });
      await expectError(buildService(em).register(7, 2, NOW), 422, ErrorCode.ACTIVITY_CANCELED);
    });

    it('422 si la inscripción todavía no abre', async () => {
      const em = buildEm({
        activity: buildActivity({ registrationOpensAt: new Date(NOW.getTime() + HOUR) }),
      });
      await expectError(buildService(em).register(7, 2, NOW), 422, ErrorCode.REGISTRATION_NOT_OPEN);
    });

    it('422 si la ventana de inscripción ya cerró', async () => {
      const em = buildEm({
        activity: buildActivity({ registrationClosesAt: new Date(NOW.getTime() - HOUR) }),
      });
      await expectError(buildService(em).register(7, 2, NOW), 422, ErrorCode.REGISTRATION_CLOSED);
    });

    it('422 si la actividad ya está cerrada', async () => {
      const em = buildEm({ activity: buildActivity({ status: ActivityStatus.CLOSED }) });
      await expectError(buildService(em).register(7, 2, NOW), 422, ErrorCode.REGISTRATION_CLOSED);
    });

    it('409 ALREADY_REGISTERED si ya tiene una inscripción activa, sin tocar el cupo', async () => {
      const em = buildEm({ alreadyRegistered: true });
      await expectError(buildService(em).register(7, 2, NOW), 409, ErrorCode.ALREADY_REGISTERED);
      expect(em.query).not.toHaveBeenCalled();
    });

    it('ALREADY_REGISTERED tiene prioridad sobre ACTIVITY_FULL', async () => {
      const em = buildEm({
        alreadyRegistered: true,
        activity: buildActivity({ enrolled: 2, capacity: 2 }),
      });
      await expectError(buildService(em).register(7, 2, NOW), 409, ErrorCode.ALREADY_REGISTERED);
    });

    it('409 ACTIVITY_FULL si ya se ve lleno, sin intentar el UPDATE', async () => {
      const em = buildEm({ activity: buildActivity({ enrolled: 2, capacity: 2 }) });
      await expectError(buildService(em).register(7, 2, NOW), 409, ErrorCode.ACTIVITY_FULL);
      expect(em.query).not.toHaveBeenCalled();
    });
  });

  describe('carreras entre peticiones', () => {
    it('409 ACTIVITY_FULL si otro usuario tomó el último cupo antes del UPDATE', async () => {
      const em = buildEm({
        activity: buildActivity({ enrolled: 1 }),
        seatClaimed: false,
        freshActivity: buildActivity({ enrolled: 2 }),
      });
      await expectError(buildService(em).register(7, 2, NOW), 409, ErrorCode.ACTIVITY_FULL);
      expect(em.save).not.toHaveBeenCalled();
    });

    it('explica el motivo real si la actividad se canceló entre la lectura y el UPDATE', async () => {
      const em = buildEm({
        seatClaimed: false,
        freshActivity: buildActivity({ status: ActivityStatus.CANCELED }),
      });
      await expectError(buildService(em).register(7, 2, NOW), 422, ErrorCode.ACTIVITY_CANCELED);
    });

    it('409 ALREADY_REGISTERED si el índice único rechaza la inscripción simultánea', async () => {
      const em = buildEm({ saveError: { driverError: { number: 2601 } } });
      await expectError(buildService(em).register(7, 2, NOW), 409, ErrorCode.ALREADY_REGISTERED);
    });

    it('propaga los errores inesperados para que la transacción se revierta', async () => {
      const em = buildEm({ saveError: new Error('conexión caída') });
      await expect(buildService(em).register(7, 2, NOW)).rejects.toThrow('conexión caída');
    });

    /**
     * Simula 10 usuarios compitiendo por 2 cupos con una "base de datos" cuyo UPDATE es atómico
     * (lo que garantiza SQL Server). Verifica que la lógica solo confía en ese UPDATE:
     * exactamente 2 ganan y las otras 8 reciben ACTIVITY_FULL, sin sobrecupo.
     */
    it('con 10 peticiones simultáneas por 2 cupos, exactamente 2 se inscriben', async () => {
      const db = { enrolled: 0, capacity: 2, registrations: new Set<number>() };
      const tick = () => new Promise((resolve) => setImmediate(resolve));

      const makeEm = (userId: number) => ({
        // La lectura previa siempre ve la actividad con cupo (el estado "viejo"), como en una carrera real.
        findOne: jest.fn(async () => {
          await tick();
          return buildActivity({ enrolled: Math.min(db.enrolled, 1), capacity: db.capacity });
        }),
        exists: jest.fn(async () => {
          await tick();
          return false;
        }),
        query: jest.fn(async () => {
          await tick();
          // Atómico: comprobar y reservar en un solo paso, como el UPDATE condicionado.
          if (db.enrolled < db.capacity) {
            db.enrolled += 1;
            return [{ id: 2 }];
          }
          return [];
        }),
        create: (_e: unknown, data: object) => data,
        save: jest.fn(async (data: object) => {
          db.registrations.add(userId);
          return { id: userId, createdAt: NOW, ...data };
        }),
      });

      const attempts = Array.from({ length: 10 }, (_, i) => {
        const userId = i + 1;
        const em = makeEm(userId);
        const dataSource = {
          transaction: (callback: (m: unknown) => unknown) => callback(em),
        } as unknown as DataSource;
        return new RegistrationsService(dataSource)
          .register(userId, 2, NOW)
          .then(() => 'ok' as const)
          .catch((e: HttpException) => (e.getResponse() as { code: string }).code);
      });

      const results = await Promise.all(attempts);

      expect(results.filter((r) => r === 'ok')).toHaveLength(2);
      expect(results.filter((r) => r === ErrorCode.ACTIVITY_FULL)).toHaveLength(8);
      expect(db.enrolled).toBe(2);
      expect(db.registrations.size).toBe(2);
    });
  });
});
