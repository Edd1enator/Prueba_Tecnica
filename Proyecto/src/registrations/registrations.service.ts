import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { Activity } from '../activities/activity.entity';
import { AuthUser } from '../auth/auth.types';
import { ActivityStatus, RegistrationStatus, Role } from '../common/enums';
import {
  conflictError,
  ErrorCode,
  forbiddenError,
  isUniqueViolation,
  notFoundError,
  unprocessableError,
} from '../common/errors';
import { RegistrationResponseDto } from './dto/registration-response.dto';
import { Registration } from './registration.entity';

@Injectable()
export class RegistrationsService {
  constructor(private readonly dataSource: DataSource) {}

  /**
   * Inscribe al usuario en la actividad. Todo ocurre en una transacción:
   *  1. Validaciones con mensajes claros (404, 422, 409).
   *  2. Reserva del cupo con un UPDATE atómico condicionado a `enrolled < capacity`.
   *  3. Inserción de la inscripción; el índice único filtrado evita la doble inscripción.
   * Si cualquier paso falla se revierte todo, incluido el cupo reservado.
   */
  async register(
    userId: number,
    activityId: number,
    now: Date = new Date(),
  ): Promise<RegistrationResponseDto> {
    return this.dataSource.transaction(async (em) => {
      const activity = await em.findOne(Activity, { where: { id: activityId } });
      this.assertOpenForRegistration(activity, now);

      const alreadyRegistered = await em.exists(Registration, {
        where: { userId, activityId, status: RegistrationStatus.ACTIVE },
      });
      if (alreadyRegistered) throw this.alreadyRegistered();

      // Respuesta rápida cuando ya se ve lleno; la garantía real es el UPDATE.
      if (activity!.enrolled >= activity!.capacity) throw this.activityFull();

      if (!(await this.claimSeat(em, activityId, now))) {
        // Perdió la carrera por el último cupo (o la actividad cambió): se explica por qué.
        const fresh = await em.findOne(Activity, { where: { id: activityId } });
        this.assertOpenForRegistration(fresh, now);
        throw this.activityFull();
      }

      try {
        const saved = await em.save(
          em.create(Registration, { userId, activityId, status: RegistrationStatus.ACTIVE }),
        );
        return {
          id: saved.id,
          activityId: saved.activityId,
          userId: saved.userId,
          status: saved.status,
          createdAt: saved.createdAt,
        };
      } catch (error) {
        // Dos peticiones del mismo usuario a la vez: gana el índice único filtrado.
        if (isUniqueViolation(error)) throw this.alreadyRegistered();
        throw error;
      }
    });
  }

  /**
   * Cancela una inscripción y libera el cupo. Pueden hacerlo su dueño o un organizador de la
   * unidad que administra la actividad. Todo ocurre en una transacción:
   *  1. Validaciones (404, 403, 409, 422).
   *  2. UPDATE condicionado a `status = 'ACTIVE'`: si dos cancelaciones llegan a la vez, solo una
   *     afecta la fila y la otra recibe 409, así el cupo nunca se libera dos veces.
   *  3. UPDATE atómico que decrementa `enrolled`.
   * La inscripción no se borra: queda como CANCELED para conservar el historial.
   */
  async cancel(registrationId: number, user: AuthUser, now: Date = new Date()): Promise<void> {
    await this.dataSource.transaction(async (em) => {
      const registration = await em.findOne(Registration, { where: { id: registrationId } });
      if (!registration) {
        throw notFoundError(ErrorCode.REGISTRATION_NOT_FOUND, 'La inscripción no existe');
      }

      const activity = await em.findOne(Activity, { where: { id: registration.activityId } });
      if (!activity) {
        throw notFoundError(ErrorCode.ACTIVITY_NOT_FOUND, 'La actividad no existe');
      }

      this.assertCanCancel(registration, activity, user);

      if (registration.status === RegistrationStatus.CANCELED) throw this.alreadyCanceled();
      if (now >= activity.startsAt) {
        throw unprocessableError(
          ErrorCode.ACTIVITY_ALREADY_STARTED,
          'La actividad ya comenzó y no se puede cancelar la inscripción',
        );
      }

      const canceled: unknown = await em.query(
        `UPDATE Registrations
            SET status = @1, canceledAt = CAST(@2 AS DATETIME2)
         OUTPUT inserted.id
          WHERE id = @0 AND status = @3`,
        [registrationId, RegistrationStatus.CANCELED, now, RegistrationStatus.ACTIVE],
      );
      // Otra petición canceló primero: no se libera el cupo una segunda vez.
      if (!Array.isArray(canceled) || canceled.length !== 1) throw this.alreadyCanceled();

      // Sin tocar rowVersion (es del control de edición). `enrolled > 0` evita violar el CHECK.
      await em.query(
        `UPDATE Activities SET enrolled = enrolled - 1 WHERE id = @0 AND enrolled > 0`,
        [registration.activityId],
      );
    });
  }

  /** Dueño de la inscripción, u organizador de la unidad que administra la actividad. */
  private assertCanCancel(registration: Registration, activity: Activity, user: AuthUser): void {
    const isOwner = registration.userId === user.id;
    const isUnitOrganizer =
      user.role === Role.ORGANIZER &&
      user.orgUnitId !== null &&
      user.orgUnitId === activity.orgUnitId;
    if (!isOwner && !isUnitOrganizer) {
      throw forbiddenError(
        ErrorCode.FORBIDDEN_REGISTRATION,
        'No tienes permiso para cancelar esta inscripción',
      );
    }
  }

  private alreadyCanceled() {
    return conflictError(
      ErrorCode.REGISTRATION_ALREADY_CANCELED,
      'La inscripción ya estaba cancelada',
    );
  }

  /**
   * Reserva un cupo de forma atómica. La condición vive en el WHERE, de modo que SQL Server
   * serializa las peticiones concurrentes sobre la fila y solo una gana el último cupo.
   * Se usa SQL directo para no incrementar `rowVersion` (que es del control de edición).
   */
  private async claimSeat(em: EntityManager, activityId: number, now: Date): Promise<boolean> {
    const rows: unknown = await em.query(
      `UPDATE Activities
          SET enrolled = enrolled + 1
       OUTPUT inserted.id
        WHERE id = @0
          AND status = @1
          AND enrolled < capacity
          AND registrationOpensAt <= CAST(@2 AS DATETIME2)
          AND registrationClosesAt > CAST(@2 AS DATETIME2)`,
      [activityId, ActivityStatus.OPEN, now],
    );
    return Array.isArray(rows) && rows.length === 1;
  }

  private assertOpenForRegistration(activity: Activity | null, now: Date): asserts activity is Activity {
    if (!activity) {
      throw notFoundError(ErrorCode.ACTIVITY_NOT_FOUND, 'La actividad no existe');
    }
    if (activity.status === ActivityStatus.CANCELED) {
      throw unprocessableError(ErrorCode.ACTIVITY_CANCELED, 'La actividad fue cancelada');
    }
    if (activity.status === ActivityStatus.CLOSED) {
      throw unprocessableError(ErrorCode.REGISTRATION_CLOSED, 'La inscripción ya cerró');
    }
    if (now < activity.registrationOpensAt) {
      throw unprocessableError(
        ErrorCode.REGISTRATION_NOT_OPEN,
        'La inscripción todavía no está abierta',
      );
    }
    if (now >= activity.registrationClosesAt) {
      throw unprocessableError(ErrorCode.REGISTRATION_CLOSED, 'La inscripción ya cerró');
    }
  }

  private alreadyRegistered() {
    return conflictError(ErrorCode.ALREADY_REGISTERED, 'Ya estás inscrito en esta actividad');
  }

  private activityFull() {
    return conflictError(ErrorCode.ACTIVITY_FULL, 'La actividad no tiene cupos disponibles');
  }
}
