import { Request } from 'express';
import { Role } from '../common/enums';

/** Contenido del JWT. */
export interface JwtPayload {
  sub: number;
  email: string;
  role: Role;
  orgUnitId: number | null;
}

/** Usuario autenticado que los guards dejan en `request.user`. */
export interface AuthUser {
  id: number;
  email: string;
  role: Role;
  orgUnitId: number | null;
}

export interface RequestWithUser extends Request {
  user: AuthUser;
}
