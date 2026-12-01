import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Relation,
} from 'typeorm';
import { RegistrationStatus } from '../common/enums';
import { Activity } from '../activities/activity.entity';
import { User } from '../users/user.entity';

/**
 * La unicidad (userId, activityId) solo cuando status = 'ACTIVE' la garantiza
 * un índice único filtrado creado en la migración InitialSchema.
 */
@Entity('Registrations')
export class Registration {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  userId: number;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'userId' })
  user: Relation<User>;

  @Column({ type: 'int' })
  activityId: number;

  @ManyToOne(() => Activity, { nullable: false })
  @JoinColumn({ name: 'activityId' })
  activity: Relation<Activity>;

  @Column({ type: 'nvarchar', length: 20, default: RegistrationStatus.ACTIVE })
  status: RegistrationStatus;

  @CreateDateColumn({ type: 'datetime2' })
  createdAt: Date;

  @Column({ type: 'datetime2', nullable: true })
  canceledAt: Date | null;
}
