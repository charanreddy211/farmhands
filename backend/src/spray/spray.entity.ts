import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';
import { User } from '../users/user.entity';
import type { SprayServiceRates, SprayServiceType } from './spray-pricing';

@Entity('spray_operator_profiles')
export class SprayOperatorProfile {
  @PrimaryColumn({ type: 'uuid' })
  userId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user!: User;

  @Column({ type: 'varchar', length: 160 })
  area!: string;

  @Column({ type: 'integer' })
  serviceRadiusKm!: number;

  @Column({ type: 'integer' })
  ratePerAcre!: number;

  @Column({ type: 'varchar', length: 160 })
  equipment!: string;

  @Column({ type: 'jsonb' })
  serviceRates!: SprayServiceRates;

  @Column({ type: 'boolean', default: false })
  available!: boolean;
}

@Entity('spray_bookings')
@Index('IDX_spray_bookings_operator_start', ['operatorId', 'startAt'])
@Index('IDX_spray_bookings_farmer', ['farmerId', 'createdAt'])
@Index('UQ_spray_booking_active_slot', ['operatorId', 'startAt'], { unique: true, where: '"status" IN (\'pending\', \'confirmed\')' })
@Index('UQ_spray_booking_idempotency', ['farmerId', 'idempotencyKey'], { unique: true })
@Index('IDX_spray_booking_pending_expiry', ['expiresAt'], { where: '"status" = \'pending\'' })
@Check('CHK_spray_booking_status', '"status" IN (\'pending\', \'confirmed\', \'declined\', \'expired\', \'cancelled\')')
@Check('CHK_spray_booking_service_type', '"serviceType" IN (\'drone\', \'petrolPump\')')
export class SprayBooking {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  operatorId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'operatorId' })
  operator!: User;

  @Column({ type: 'uuid' })
  farmerId!: string;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'farmerId' })
  farmer!: User;

  @Column({ type: 'varchar', length: 160 })
  farmerName!: string;

  @Column({ type: 'timestamptz' })
  startAt!: Date;

  @Column({ type: 'timestamptz' })
  endAt!: Date;

  @Column({ type: 'double precision' })
  areaAcres!: number;

  @Column({ type: 'jsonb' })
  location!: { address: string; latitude: number; longitude: number };

  @Column({ type: 'varchar', length: 80 })
  crop!: string;

  @Column({ type: 'varchar', length: 500, default: '' })
  notes!: string;

  @Column({ type: 'integer' })
  ratePerAcre!: number;

  // Historical bookings may have no known service type.
  @Column({ type: 'varchar', length: 20, nullable: true })
  serviceType!: SprayServiceType | null;

  @Column({ type: 'varchar', length: 20, default: 'pending' })
  status!: 'pending' | 'confirmed' | 'declined' | 'expired' | 'cancelled';

  @Column({ type: 'timestamptz', default: () => 'now()' })
  expiresAt!: Date;

  @Column({ type: 'timestamptz', nullable: true })
  respondedAt!: Date | null;

  @Column({ type: 'uuid', nullable: true })
  cancelledBy!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @Column({ type: 'varchar', length: 200 })
  idempotencyKey!: string;

  @Column({ type: 'varchar', length: 64 })
  requestHash!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}

