import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSavedWorkerNotificationTimestamp1761332100000 implements MigrationInterface {
  name = 'AddSavedWorkerNotificationTimestamp1761332100000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "saved_workers" ADD COLUMN IF NOT EXISTS "lastNotifiedAt" timestamptz');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "saved_workers" DROP COLUMN IF EXISTS "lastNotifiedAt"');
  }
}
