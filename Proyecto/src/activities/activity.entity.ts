import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Relation,
  VersionColumn,
} from 'typeorm';
import { ActivityStatus } from '../common/enums';
import { ActivityType } from '../activity-types/activity-type.entity';
import { OrgUnit } from '../org-units/org-unit.entity';

/** Los requisitos de participación se guardan como JSON (NVARCHAR(MAX) con CHECK ISJSON). */
const jsonTransformer = {
  to: (value: unknown) => (value == null ? null : JSON.stringify(value)),
  from: (value: string | null) => (value == null ? null : JSON.parse(value)),
};

@Entity('Activities')
export class Activity {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'int' })
  orgUnitId: number;

  @ManyToOne(() => OrgUnit, { nullable: false })
  @JoinColumn({ name: 'orgUnitId' })
  orgUnit: Relation<OrgUnit>;

  @Column({ type: 'int' })
  typeId: number;

  @ManyToOne(() => ActivityType, { nullable: false })
  @JoinColumn({ name: 'typeId' })
  type: Relation<ActivityType>;

  @Column({ type: 'nvarchar', length: 200 })
  title: string;

  @Column({ type: 'nvarchar', length: 'MAX', nullable: true })
  description: string | null;

  @Column({ type: 'nvarchar', length: 200, nullable: true })
  location: string | null;

  @Column({
    type: 'nvarchar',
    length: 'MAX',
    nullable: true,
    transformer: jsonTransformer,
  })
  requirements: Record<string, unknown> | null;

  @Column({ type: 'int' })
  capacity: number;

  @Column({ type: 'int' })
  minParticipants: number;

  /** Contador de cupos ocupados: se modifica con UPDATE atómico. */
  @Column({ type: 'int', default: 0 })
  enrolled: number;

  @Column({ type: 'datetime2' })
  registrationOpensAt: Date;

  @Column({ type: 'datetime2' })
  registrationClosesAt: Date;

  @Column({ type: 'datetime2' })
  startsAt: Date;

  @Column({ type: 'nvarchar', length: 20, default: ActivityStatus.OPEN })
  status: ActivityStatus;

  /** Control de concurrencia optimista para las ediciones del organizador. */
  @VersionColumn({ name: 'rowVersion' })
  rowVersion: number;

  @CreateDateColumn({ type: 'datetime2' })
  createdAt: Date;
}
