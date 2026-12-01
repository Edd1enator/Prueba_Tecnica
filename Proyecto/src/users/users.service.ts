import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { User } from './user.entity';

@Injectable()
export class UsersService {
  constructor(@InjectRepository(User) private readonly users: Repository<User>) {}

  /** Incluye passwordHash, que la entidad excluye por defecto. */
  findByEmailWithPassword(email: string): Promise<User | null> {
    return this.users
      .createQueryBuilder('u')
      .addSelect('u.passwordHash')
      .where('u.email = :email', { email })
      .getOne();
  }

  findById(id: number): Promise<User | null> {
    return this.users.findOne({ where: { id } });
  }

  existsByEmail(email: string): Promise<boolean> {
    return this.users.exists({ where: { email } });
  }

  create(data: Pick<User, 'email' | 'passwordHash' | 'fullName'> & Partial<User>): Promise<User> {
    return this.users.save(this.users.create(data));
  }
}
