import { ExecutionContext, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { Role } from '../../common/enums';
import { JwtAuthGuard } from './jwt-auth.guard';
import { RolesGuard } from './roles.guard';

const contextWith = (request: object): ExecutionContext =>
  ({
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => undefined,
    getClass: () => undefined,
  }) as unknown as ExecutionContext;

describe('JwtAuthGuard', () => {
  const jwt = { verifyAsync: jest.fn() } as unknown as jest.Mocked<JwtService>;
  const guard = new JwtAuthGuard(jwt);

  beforeEach(() => jest.resetAllMocks());

  it('rechaza peticiones sin token', async () => {
    await expect(guard.canActivate(contextWith({ headers: {} }))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rechaza un esquema distinto de Bearer', async () => {
    const request = { headers: { authorization: 'Basic abc' } };
    await expect(guard.canActivate(contextWith(request))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rechaza un token inválido o vencido', async () => {
    jwt.verifyAsync.mockRejectedValue(new Error('jwt expired'));
    const request = { headers: { authorization: 'Bearer vencido' } };
    await expect(guard.canActivate(contextWith(request))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('deja el usuario en la petición cuando el token es válido', async () => {
    jwt.verifyAsync.mockResolvedValue({ sub: 7, email: 'a@b.com', role: Role.ORGANIZER, orgUnitId: 2 });
    const request: { headers: object; user?: unknown } = {
      headers: { authorization: 'Bearer bueno' },
    };

    await expect(guard.canActivate(contextWith(request))).resolves.toBe(true);
    expect(request.user).toEqual({ id: 7, email: 'a@b.com', role: Role.ORGANIZER, orgUnitId: 2 });
  });
});

describe('RolesGuard', () => {
  const reflector = { getAllAndOverride: jest.fn() } as unknown as jest.Mocked<Reflector>;
  const guard = new RolesGuard(reflector);

  it('permite el acceso si el endpoint no exige roles', () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);
    expect(guard.canActivate(contextWith({ user: { role: Role.PARTICIPANT } }))).toBe(true);
  });

  it('permite el acceso si el rol del usuario está permitido', () => {
    reflector.getAllAndOverride.mockReturnValue([Role.ORGANIZER]);
    expect(guard.canActivate(contextWith({ user: { role: Role.ORGANIZER } }))).toBe(true);
  });

  it('responde 403 si el rol no está permitido', () => {
    reflector.getAllAndOverride.mockReturnValue([Role.ORGANIZER]);
    expect(() => guard.canActivate(contextWith({ user: { role: Role.PARTICIPANT } }))).toThrow(
      ForbiddenException,
    );
  });
});
