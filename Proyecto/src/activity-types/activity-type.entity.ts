import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('ActivityTypes')
export class ActivityType {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'nvarchar', length: 100, unique: true })
  name: string;
}
