import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export type NotificationOutboxStatus = 'pending' | 'processing' | 'sent' | 'failed';

export type PushNotificationPayload = {
  title: string;
  body: string;
  data: { type: string; requestId?: string; [key: string]: unknown };
  channelId?: string;
  priority?: 'default' | 'normal' | 'high';
};

@Entity('notification_outbox')
@Index('IDX_notification_outbox_due', ['status', 'nextAttemptAt'])
export class NotificationOutbox {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid', array: true })
  recipientIds!: string[];

  @Column({ type: 'jsonb' })
  payload!: PushNotificationPayload;

  @Column({ type: 'varchar', length: 20, default: 'pending' })
  status!: NotificationOutboxStatus;

  @Column({ type: 'integer', default: 0 })
  attemptCount!: number;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  nextAttemptAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  lockedUntil!: Date | null;

  @Column({ type: 'text', nullable: true })
  lastError!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  sentAt!: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
