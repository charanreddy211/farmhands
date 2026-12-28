import { Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn } from 'typeorm';
import { RequestEntity } from './request.entity';
import { User } from '../users/user.entity';

export type BookingStatus = 'confirmed' | 'cancelled' | 'completed';
export type TractorBookingProgress = 'accepted' | 'on_the_way' | 'arrived' | 'working' | 'done';
export type BookingCancellationReason =
  | 'plans_changed'
  | 'found_another_worker'
  | 'dates_changed'
  | 'field_not_ready'
  | 'tractor_broke_down'
  | 'emergency'
  | 'booked_by_mistake'
  | 'other';

@Index('IDX_bookings_worker_status', ['workerId', 'status'])
@Index('IDX_bookings_farmer_status', ['farmerId', 'status'])
@Entity('bookings')
export class Booking {
  @PrimaryColumn({ type: 'uuid' })
  requestId!: string;

  @PrimaryColumn({ type: 'uuid' })
  workerId!: string;

  @Column({ type: 'uuid' })
  farmerId!: string;

  @Column({ type: 'varchar', length: 20, default: 'confirmed' })
  status!: BookingStatus;

  @Column({ type: 'varchar', length: 20, nullable: true })
  tractorProgress!: TractorBookingProgress | null;

  @Column({ type: 'timestamptz', nullable: true })
  tractorProgressUpdatedAt!: Date | null;

  @Column({ type: 'integer', default: 1 })
  peopleCount!: number;

  @Column({ type: 'varchar', length: 40, nullable: true })
  cancellationReason!: BookingCancellationReason | null;

  @Column({ type: 'uuid', nullable: true })
  cancelledBy!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @Column({ type: 'timestamptz' })
  confirmedAt!: Date;

  @ManyToOne(() => RequestEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'requestId' })
  request!: RequestEntity;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'workerId' })
  worker!: User;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'farmerId' })
  farmer!: User;
}
