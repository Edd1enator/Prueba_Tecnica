import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('OrgUnits')
export class OrgUnit {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'nvarchar', length: 150 })
  name: string;

  @Column({ type: 'nvarchar', length: 30, unique: true })
  code: string;
}
