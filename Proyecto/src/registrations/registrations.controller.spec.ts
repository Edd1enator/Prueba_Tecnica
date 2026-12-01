import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RegistrationStatus, Role } from '../common/enums';
import {
  conflictError,
  ErrorCode,
  forbiddenError,
  notFoundError,
} from '../common/errors';
import { RegistrationsController } from './registrations.controller';
import { RegistrationsService } from './registrations.service';

describe('RegistrationsController (HTTP)', () => {
  let app: INestApplication;
  let token: string;
  const service = { register: jest.fn(), cancel: jest.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        JwtModule.register({ global: true, secret: 'test-secret', signOptions: { expiresIn: '1h' } }),
        ThrottlerModule.forRoot([{ ttl: 60_000, limit: 1000 }]),
      ],
      controllers: [RegistrationsController],
      providers: [JwtAuthGuard, { provide: RegistrationsService, useValue: service }],
    }).compile();

    app = moduleRef.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    await app.init();

    token = await moduleRef.get(JwtService).signAsync({
      sub: 7,
      email: 'p1@demo.edu',
      role: Role.PARTICIPANT,
      orgUnitId: null,
    });
  });

  afterAll(() => app.close());
  beforeEach(() => jest.clearAllMocks());

  it('401 sin token', async () => {
    await request(app.getHttpServer()).post('/activities/2/registrations').expect(401);
    expect(service.register).not.toHaveBeenCalled();
  });

  it('400 si el id de la actividad no es un número', async () => {
    const res = await request(app.getHttpServer())
      .post('/activities/abc/registrations')
      .set('Authorization', `Bearer ${token}`)
      .expect(400);

    expect(res.body.message).toBe('El id de la actividad debe ser un número');
  });

  it('201 usa el usuario del token y el id de la ruta', async () => {
    service.register.mockResolvedValue({
      id: 15,
      activityId: 2,
      userId: 7,
      status: RegistrationStatus.ACTIVE,
      createdAt: '2026-12-01T12:00:00.000Z',
    });

    const res = await request(app.getHttpServer())
      .post('/activities/2/registrations')
      .set('Authorization', `Bearer ${token}`)
      .expect(201);

    expect(service.register).toHaveBeenCalledWith(7, 2);
    expect(res.body).toMatchObject({ id: 15, status: 'ACTIVE' });
  });

  it('409 con el código de negocio cuando no hay cupo', async () => {
    service.register.mockRejectedValue(
      conflictError(ErrorCode.ACTIVITY_FULL, 'La actividad no tiene cupos disponibles'),
    );

    const res = await request(app.getHttpServer())
      .post('/activities/2/registrations')
      .set('Authorization', `Bearer ${token}`)
      .expect(409);

    expect(res.body).toMatchObject({
      statusCode: 409,
      code: 'ACTIVITY_FULL',
      message: 'La actividad no tiene cupos disponibles',
    });
  });

  describe('DELETE /registrations/:id', () => {
    it('401 sin token', async () => {
      await request(app.getHttpServer()).delete('/registrations/15').expect(401);
      expect(service.cancel).not.toHaveBeenCalled();
    });

    it('400 si el id no es un número', async () => {
      const res = await request(app.getHttpServer())
        .delete('/registrations/abc')
        .set('Authorization', `Bearer ${token}`)
        .expect(400);

      expect(res.body.message).toBe('El id de la inscripción debe ser un número');
    });

    it('204 sin cuerpo, usando el usuario del token', async () => {
      service.cancel.mockResolvedValue(undefined);

      const res = await request(app.getHttpServer())
        .delete('/registrations/15')
        .set('Authorization', `Bearer ${token}`)
        .expect(204);

      expect(res.body).toEqual({});
      expect(service.cancel).toHaveBeenCalledWith(
        15,
        expect.objectContaining({ id: 7, role: Role.PARTICIPANT }),
      );
    });

    it('403 con el código de negocio si no es el dueño', async () => {
      service.cancel.mockRejectedValue(
        forbiddenError(ErrorCode.FORBIDDEN_REGISTRATION, 'No tienes permiso para cancelar esta inscripción'),
      );

      const res = await request(app.getHttpServer())
        .delete('/registrations/15')
        .set('Authorization', `Bearer ${token}`)
        .expect(403);

      expect(res.body.code).toBe('FORBIDDEN_REGISTRATION');
    });

    it('404 si la inscripción no existe', async () => {
      service.cancel.mockRejectedValue(
        notFoundError(ErrorCode.REGISTRATION_NOT_FOUND, 'La inscripción no existe'),
      );

      const res = await request(app.getHttpServer())
        .delete('/registrations/99')
        .set('Authorization', `Bearer ${token}`)
        .expect(404);

      expect(res.body.code).toBe('REGISTRATION_NOT_FOUND');
    });

    it('409 si ya estaba cancelada', async () => {
      service.cancel.mockRejectedValue(
        conflictError(ErrorCode.REGISTRATION_ALREADY_CANCELED, 'La inscripción ya estaba cancelada'),
      );

      await request(app.getHttpServer())
        .delete('/registrations/15')
        .set('Authorization', `Bearer ${token}`)
        .expect(409);
    });
  });
});
