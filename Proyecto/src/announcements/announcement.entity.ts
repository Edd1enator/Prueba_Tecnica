import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Relation,
} from 'typeorm';
import { Activity } from '../activities/activity.entity';
import { User } from '../users/user.entity';

@Entity('Announcements')
export class Announcement {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  activityId: number;

  @ManyToOne(() => Activity, { nullable: false })
  @JoinColumn({ name: 'activityId' })
  activity: Relation<Activity>;

  /** Nulo cuando el aviso lo genera el sistema (p. ej. cancelación por mínimo). */
  @Column({ type: 'int', nullable: true })
  authorId: number | null;

  @ManyToOne(() => User, { nullable: true })
  @JoinColumn({ name: 'authorId' })
  author: Relation<User> | null;

  @Column({ type: 'nvarchar', length: 200 })
  title: string;

  @Column({ type: 'nvarchar', length: 'MAX' })
  body: string;

  @CreateDateColumn({ type: 'datetime2' })
  publishedAt: Date;
}
