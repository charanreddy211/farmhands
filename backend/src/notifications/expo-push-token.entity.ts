import { CreateDateColumn, Entity, Index, PrimaryColumn, UpdateDateColumn, Column } from 'typeorm';

@Entity('expo_push_tokens')
@Index('IDX_expo_push_tokens_userId', ['userId'])
export class ExpoPushToken {
  @PrimaryColumn({ type: 'varchar', length: 255 })
  token!: string;

  @Column({ type: 'uuid' })
  userId!: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt!: Date;
}
