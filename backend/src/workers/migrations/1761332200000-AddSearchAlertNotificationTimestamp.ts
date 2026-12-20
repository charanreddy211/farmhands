import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSearchAlertNotificationTimestamp1761332200000 implements MigrationInterface {
  name = 'AddSearchAlertNotificationTimestamp1761332200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "worker_search_alerts" ADD COLUMN IF NOT EXISTS "lastNotifiedAt" timestamptz');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "worker_search_alerts" DROP COLUMN IF EXISTS "lastNotifiedAt"');
  }
}
