import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAdminOperations1800000700000 implements MigrationInterface {
  name = 'CreateAdminOperations1800000700000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE admin_report_reviews (
      "reportId" uuid PRIMARY KEY REFERENCES support_reports(id) ON DELETE CASCADE,
      status varchar(20) NOT NULL CHECK (status IN ('reviewing', 'resolved', 'dismissed')),
      "reviewedBy" uuid NOT NULL,
      "updatedAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query(`CREATE TABLE admin_operation_audit (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      "actorId" uuid NOT NULL,
      "actorEmail" varchar(254) NOT NULL,
      "actorRole" varchar(20) NOT NULL CHECK ("actorRole" IN ('admin', 'support')),
      "targetType" varchar(20) NOT NULL CHECK ("targetType" IN ('support', 'report', 'staff')),
      "targetId" uuid NOT NULL,
      "previousStatus" varchar(20) NOT NULL,
      "newStatus" varchar(20) NOT NULL,
      reason varchar(500) NOT NULL CHECK (length(trim(reason)) > 0),
      "createdAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await q.query('CREATE INDEX "IDX_admin_operation_audit_created" ON admin_operation_audit ("createdAt" DESC, id DESC)');
    await q.query('CREATE INDEX "IDX_admin_operation_audit_target" ON admin_operation_audit ("targetType", "targetId")');
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE admin_operation_audit');
    await q.query('DROP TABLE admin_report_reviews');
  }
}
