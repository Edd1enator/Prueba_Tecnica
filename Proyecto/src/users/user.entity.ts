import {
  Column,
  CreateDateColumn,
  Entity,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Relation,
} from 'typeorm';
import { Role } from '../common/enums';
import { OrgUnit } from '../org-units/org-unit.entity';

@Entity('Users')
export class User {
  @PrimaryGeneratedColumn()
  id: number;

  /** Solo los organizadores pertenecen a una unidad. */
  @Column({ type: 'int', nullable: true })
  orgUnitId: number | null;

  @ManyToOne(() => OrgUnit, { nullable: true })
  @JoinColumn({ name: 'orgUnitId' })
  orgUnit: Relation<OrgUnit> | null;

  @Column({ type: 'nvarchar', length: 255, unique: true })
  email: string;

  @Column({ type: 'nvarchar', length: 255, select: false })
  passwordHash: string;

  @Column({ type: 'nvarchar', length: 200 })
  fullName: string;

  @Column({ type: 'nvarchar', length: 30, nullable: true })
  phone: string | null;

  @Column({ type: 'nvarchar', length: 20, default: Role.PARTICIPANT })
  role: Role;

  @CreateDateColumn({ type: 'datetime2' })
  createdAt: Date;
}
