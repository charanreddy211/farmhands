import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';

export const STAFF_ROLES = ['admin', 'support', 'verifier', 'analyst'] as const;
export type StaffRole = typeof STAFF_ROLES[number];

@Entity('admin_staff')
export class Staff {
  @PrimaryGeneratedColumn('uuid') id!: string;
  @Column({ length: 254, unique: true }) email!: string;
  @Column({ type: 'text', select: false }) passwordHash!: string;
  @Column({ length: 20 }) role!: StaffRole;
  @Column({ default: true }) enabled!: boolean;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt!: Date;
}

@Entity('admin_sessions')
@Index('IDX_admin_sessions_staff', ['staffId'])
export class StaffSession {
  @PrimaryColumn({ type: 'varchar', length: 64 }) tokenHash!: string;
  @Column({ type: 'uuid' }) staffId!: string;
  @Column({ type: 'timestamptz' }) expiresAt!: Date;
}
