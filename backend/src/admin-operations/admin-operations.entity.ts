import { Column, Entity, JoinColumn, OneToOne, PrimaryColumn } from 'typeorm';
import { SupportReport } from '../support/support-report.entity';

// These entities also create the operations tables in disposable local
// databases where TypeORM synchronization is enabled.
@Entity('admin_report_reviews')
export class AdminReportReview {
  @PrimaryColumn({ type: 'uuid' }) reportId!: string;
  @OneToOne(() => SupportReport, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'reportId' }) report!: SupportReport;
  @Column({ type: 'varchar', length: 20 }) status!: string;
  @Column({ type: 'uuid' }) reviewedBy!: string;
  @Column({ type: 'timestamptz', default: () => 'now()' }) updatedAt!: Date;
}

@Entity('admin_operation_audit')
export class AdminOperationAudit {
  @PrimaryColumn({ type: 'uuid', default: () => 'gen_random_uuid()' }) id!: string;
  @Column({ type: 'uuid' }) actorId!: string;
  @Column({ type: 'varchar', length: 254 }) actorEmail!: string;
  @Column({ type: 'varchar', length: 20 }) actorRole!: string;
  @Column({ type: 'varchar', length: 20 }) targetType!: string;
  @Column({ type: 'uuid' }) targetId!: string;
  @Column({ type: 'varchar', length: 20 }) previousStatus!: string;
  @Column({ type: 'varchar', length: 20 }) newStatus!: string;
  @Column({ type: 'varchar', length: 500 }) reason!: string;
  @Column({ type: 'timestamptz', default: () => 'now()' }) createdAt!: Date;
}
