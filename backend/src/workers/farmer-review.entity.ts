import { Check, Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export type FarmerPaymentStatus = 'paid' | 'not_paid';
export type FarmerReviewTag = 'clear_instructions' | 'good_farm' | 'late_payment';

@Entity('farmer_reviews')
@Index('IDX_farmer_reviews_farmer_created', ['farmerId', 'createdAt'])
@Index('IDX_farmer_reviews_booking', ['requestId', 'workerId'], { unique: true })
@Check('CHK_farmer_reviews_rating', '"rating" >= 1 AND "rating" <= 5')
@Check('CHK_farmer_reviews_payment_status', '"paymentStatus" IS NULL OR "paymentStatus" IN (\'paid\', \'not_paid\')')
export class FarmerReview {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'uuid' })
  requestId!: string;

  @Column({ type: 'uuid' })
  workerId!: string;

  @Column({ type: 'uuid' })
  farmerId!: string;

  @Column({ type: 'integer' })
  rating!: number;

  @Column({ type: 'text', default: '' })
  comment!: string;

  @Column({ type: 'varchar', length: 20, nullable: true })
  paymentStatus!: FarmerPaymentStatus | null;

  @Column({ type: 'text', array: true, default: () => "'{}'" })
  tags!: FarmerReviewTag[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
