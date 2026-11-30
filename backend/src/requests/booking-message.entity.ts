import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('booking_messages')
@Index('IDX_booking_messages_booking_created', ['requestId', 'workerId', 'createdAt'])
export class BookingMessage {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  requestId!: string;

  @Column({ type: 'uuid' })
  workerId!: string;

  @Column({ type: 'uuid' })
  senderId!: string;

  // PostgreSQL does not support a length option for the `text` type.
  // Keep the database column as text; request validation limits message size.
  @Column({ type: 'text' })
  message!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
