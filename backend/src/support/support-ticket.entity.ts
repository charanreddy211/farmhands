import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity('support_tickets')
export class SupportTicket {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column('uuid')
  requesterId!: string;

  @Column({ length: 120 })
  subject!: string;

  @Column({ type: 'text' })
  message!: string;

  @Column({ length: 20, default: 'open' })
  status!: 'open' | 'in_progress' | 'resolved';

  @CreateDateColumn()
  createdAt!: Date;
}
