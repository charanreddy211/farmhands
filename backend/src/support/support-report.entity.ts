import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('support_reports')
export class SupportReport {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  reporterId!: string;

  @Column('uuid', { nullable: true })
  reportedUserId!: string | null;

  @Column({ length: 10 })
  action!: 'report' | 'block';

  @Column({ length: 30 })
  reason!: string;

  @Column({ type: 'text', default: '' })
  details!: string;

  @CreateDateColumn()
  createdAt!: Date;
}
