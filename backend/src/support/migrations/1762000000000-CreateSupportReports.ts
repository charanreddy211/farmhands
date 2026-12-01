import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSupportReports1762000000000 implements MigrationInterface {
  name = 'CreateSupportReports1762000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "support_reports" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "reporterId" uuid NOT NULL,
        "reportedUserId" uuid,
        "action" character varying(10) NOT NULL,
        "reason" character varying(30) NOT NULL,
        "details" text NOT NULL DEFAULT '',
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_support_reports_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_support_reports_reporter" FOREIGN KEY ("reporterId") REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_support_reports_reported" FOREIGN KEY ("reportedUserId") REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS "support_reports"`);
  }
}
