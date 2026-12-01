import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import { Role } from '../common/enums';
import { isUniqueViolation } from '../common/errors';
import { User } from '../users/user.entity';
import { UsersService } from '../users/users.service';
import { JwtPayload } from './auth.types';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

const BCRYPT_ROUNDS = 10;
// Hash de una contraseña inexistente: se compara cuando el correo no existe
// para que el tiempo de respuesta no revele si la cuenta existe.
const DUMMY_HASH = bcrypt.hashSync('contraseña-inexistente', BCRYPT_ROUNDS);
const INVALID_CREDENTIALS = 'Correo o contraseña incorrectos';

export interface PublicUser {
  id: number;
  email: string;
  fullName: string;
  phone: string | null;
  role: Role;
  orgUnitId: number | null;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly jwt: JwtService,
  ) {}

  /** Toda cuenta nueva es PARTICIPANT: los organizadores los crea la institución. */
  async register(dto: RegisterDto): Promise<PublicUser> {
    if (await this.users.existsByEmail(dto.email)) {
      throw new ConflictException('El correo ya está registrado');
    }

    const passwordHash = await bcrypt.hash(dto.password, BCRYPT_ROUNDS);

    try {
      const user = await this.users.create({
        email: dto.email,
        passwordHash,
        fullName: dto.fullName,
        phone: dto.phone ?? null,
        role: Role.PARTICIPANT,
      });
      return this.toPublic(user);
    } catch (error) {
      // Dos registros simultáneos con el mismo correo: gana el índice único.
      if (isUniqueViolation(error)) {
        throw new ConflictException('El correo ya está registrado');
      }
      throw error;
    }
  }

  async login(dto: LoginDto): Promise<{ accessToken: string; user: PublicUser }> {
    const user = await this.users.findByEmailWithPassword(dto.email);
    const valid = await bcrypt.compare(dto.password, user?.passwordHash ?? DUMMY_HASH);

    if (!user || !valid) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      orgUnitId: user.orgUnitId,
    };

    return { accessToken: await this.jwt.signAsync(payload), user: this.toPublic(user) };
  }

  async me(userId: number): Promise<PublicUser> {
    const user = await this.users.findById(userId);
    if (!user) {
      throw new UnauthorizedException('La sesión ya no es válida');
    }
    return this.toPublic(user);
  }

  private toPublic(user: User): PublicUser {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      phone: user.phone ?? null,
      role: user.role,
      orgUnitId: user.orgUnitId ?? null,
    };
  }
}
