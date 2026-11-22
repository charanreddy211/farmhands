import { Check, Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

@Entity('farmer_reviews')
@Index('IDX_farmer_reviews_farmer_created', ['farmerId', 'createdAt'])
@Index('IDX_farmer_reviews_booking', ['requestId', 'workerId'], { unique: true })
@Check('CHK_farmer_reviews_rating', '"rating" >= 1 AND "rating" <= 5')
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

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;
}
