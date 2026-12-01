import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

/** Códigos de negocio estables: el frontend decide qué mostrar según `code`, no según el texto. */
export enum ErrorCode {
  ACTIVITY_NOT_FOUND = 'ACTIVITY_NOT_FOUND',
  ACTIVITY_CANCELED = 'ACTIVITY_CANCELED',
  REGISTRATION_NOT_OPEN = 'REGISTRATION_NOT_OPEN',
  REGISTRATION_CLOSED = 'REGISTRATION_CLOSED',
  ALREADY_REGISTERED = 'ALREADY_REGISTERED',
  ACTIVITY_FULL = 'ACTIVITY_FULL',
  REGISTRATION_NOT_FOUND = 'REGISTRATION_NOT_FOUND',
  REGISTRATION_ALREADY_CANCELED = 'REGISTRATION_ALREADY_CANCELED',
  ACTIVITY_ALREADY_STARTED = 'ACTIVITY_ALREADY_STARTED',
  FORBIDDEN_REGISTRATION = 'FORBIDDEN_REGISTRATION',
}

export const notFoundError = (code: ErrorCode, message: string) =>
  new NotFoundException({ statusCode: 404, error: 'Not Found', code, message });

export const forbiddenError = (code: ErrorCode, message: string) =>
  new ForbiddenException({ statusCode: 403, error: 'Forbidden', code, message });

export const conflictError = (code: ErrorCode, message: string) =>
  new ConflictException({ statusCode: 409, error: 'Conflict', code, message });

export const unprocessableError = (code: ErrorCode, message: string) =>
  new UnprocessableEntityException({
    statusCode: 422,
    error: 'Unprocessable Entity',
    code,
    message,
  });

/** Códigos de SQL Server para violación de restricción o índice único. */
export const isUniqueViolation = (error: unknown): boolean => {
  const number = (error as { driverError?: { number?: number } })?.driverError?.number;
  return number === 2627 || number === 2601;
};
