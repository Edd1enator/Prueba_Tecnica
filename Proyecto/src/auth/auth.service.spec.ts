import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { Role } from '../common/enums';
import { User } from '../users/user.entity';
import { UsersService } from '../users/users.service';
import { AuthService } from './auth.service';

const buildUser = (overrides: Partial<User> = {}): User =>
  ({
    id: 7,
    email: 'maria@correo.com',
    passwordHash: bcrypt.hashSync('Segura123', 4),
    fullName: 'María López',
    phone: null,
    role: Role.PARTICIPANT,
    orgUnitId: null,
    ...overrides,
  }) as User;

describe('AuthService', () => {
  let users: jest.Mocked<UsersService>;
  let jwt: jest.Mocked<JwtService>;
  let service: AuthService;

  beforeEach(() => {
    users = {
      existsByEmail: jest.fn(),
      findByEmailWithPassword: jest.fn(),
      findById: jest.fn(),
      create: jest.fn(),
    } as unknown as jest.Mocked<UsersService>;
    jwt = { signAsync: jest.fn().mockResolvedValue('token-firmado') } as unknown as jest.Mocked<JwtService>;
    service = new AuthService(users, jwt);
  });

  describe('register', () => {
    const dto = { email: 'maria@correo.com', password: 'Segura123', fullName: 'María López' };

    it('guarda la contraseña cifrada y asigna el rol PARTICIPANT', async () => {
      users.existsByEmail.mockResolvedValue(false);
      users.create.mockImplementation(async (data) => buildUser({ ...data } as Partial<User>));

      const result = await service.register({ ...dto, role: 'ORGANIZER' } as never);

      const saved = users.create.mock.calls[0][0];
      expect(saved.passwordHash).not.toBe(dto.password);
      expect(await bcrypt.compare(dto.password, saved.passwordHash)).toBe(true);
      expect(saved.role).toBe(Role.PARTICIPANT);
      expect(result.role).toBe(Role.PARTICIPANT);
    });

    it('no devuelve el hash de la contraseña', async () => {
      users.existsByEmail.mockResolvedValue(false);
      users.create.mockResolvedValue(buildUser());

      const result = await service.register(dto);

      expect(result).not.toHaveProperty('passwordHash');
    });

    it('responde 409 si el correo ya existe', async () => {
      users.existsByEmail.mockResolvedValue(true);

      await expect(service.register(dto)).rejects.toBeInstanceOf(ConflictException);
      expect(users.create).not.toHaveBeenCalled();
    });

    it('responde 409 si la base rechaza el correo por duplicado (registros simultáneos)', async () => {
      users.existsByEmail.mockResolvedValue(false);
      users.create.mockRejectedValue({ driverError: { number: 2627 } });

      await expect(service.register(dto)).rejects.toBeInstanceOf(ConflictException);
    });

    it('propaga los errores que no son de duplicado', async () => {
      users.existsByEmail.mockResolvedValue(false);
      users.create.mockRejectedValue(new Error('conexión caída'));

      await expect(service.register(dto)).rejects.toThrow('conexión caída');
    });
  });

  describe('login', () => {
    it('devuelve el token y el usuario cuando las credenciales son correctas', async () => {
      users.findByEmailWithPassword.mockResolvedValue(buildUser({ role: Role.ORGANIZER, orgUnitId: 3 }));

      const result = await service.login({ email: 'maria@correo.com', password: 'Segura123' });

      expect(result.accessToken).toBe('token-firmado');
      expect(result.user).toMatchObject({ id: 7, role: Role.ORGANIZER });
      expect(result.user).not.toHaveProperty('passwordHash');
      expect(jwt.signAsync).toHaveBeenCalledWith({
        sub: 7,
        email: 'maria@correo.com',
        role: Role.ORGANIZER,
        orgUnitId: 3,
      });
    });

    it('responde 401 con contraseña incorrecta', async () => {
      users.findByEmailWithPassword.mockResolvedValue(buildUser());

      await expect(
        service.login({ email: 'maria@correo.com', password: 'Otra12345' }),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(jwt.signAsync).not.toHaveBeenCalled();
    });

    it('usa el mismo mensaje para correo inexistente y contraseña incorrecta', async () => {
      users.findByEmailWithPassword.mockResolvedValueOnce(null);
      const unknown = await service
        .login({ email: 'nadie@correo.com', password: 'Segura123' })
        .catch((e) => e);

      users.findByEmailWithPassword.mockResolvedValueOnce(buildUser());
      const wrong = await service
        .login({ email: 'maria@correo.com', password: 'Otra12345' })
        .catch((e) => e);

      expect(unknown).toBeInstanceOf(UnauthorizedException);
      expect(unknown.message).toBe(wrong.message);
    });
  });

  describe('me', () => {
    it('devuelve el perfil del usuario', async () => {
      users.findById.mockResolvedValue(buildUser());
      await expect(service.me(7)).resolves.toMatchObject({ id: 7, email: 'maria@correo.com' });
    });

    it('responde 401 si el usuario ya no existe', async () => {
      users.findById.mockResolvedValue(null);
      await expect(service.me(99)).rejects.toBeInstanceOf(UnauthorizedException);
    });
  });
});
