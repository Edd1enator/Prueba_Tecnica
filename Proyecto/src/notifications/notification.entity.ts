import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Relation,
} from 'typeorm';
import { NotificationStatus, NotificationType } from '../common/enums';
import { Announcement } from '../announcements/announcement.entity';
import { User } from '../users/user.entity';

/** Una fila por destinatario: el texto vive una sola vez en Announcement. */
@Entity('Notifications')
export class Notification {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  announcementId: number;

  @ManyToOne(() => Announcement, { nullable: false })
  @JoinColumn({ name: 'announcementId' })
  announcement: Relation<Announcement>;

  @Column({ type: 'int' })
  userId: number;

  @ManyToOne(() => User, { nullable: false })
  @JoinColumn({ name: 'userId' })
  user: Relation<User>;

  @Column({ type: 'nvarchar', length: 30, default: NotificationType.ANNOUNCEMENT })
  type: NotificationType;

  @Column({ type: 'nvarchar', length: 20, default: NotificationStatus.PENDING })
  status: NotificationStatus;

  @Column({ type: 'datetime2', nullable: true })
  sentAt: Date | null;

  @CreateDateColumn({ type: 'datetime2' })
  createdAt: Date;
}
