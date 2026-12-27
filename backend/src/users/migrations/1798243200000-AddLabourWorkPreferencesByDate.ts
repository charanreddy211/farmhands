import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddLabourWorkPreferencesByDate1798243200000 implements MigrationInterface {
  name = 'AddLabourWorkPreferencesByDate1798243200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "labourWorkPreferencesByDate" jsonb NOT NULL DEFAULT '{}'::jsonb`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "labourWorkPreferencesByDate"`);
  }
}
