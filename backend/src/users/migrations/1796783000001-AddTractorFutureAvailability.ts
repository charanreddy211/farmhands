import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTractorFutureAvailability1796783000001 implements MigrationInterface {
  name = 'AddTractorFutureAvailability1796783000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorAvailableDates" date[] NOT NULL DEFAULT '{}'`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorAvailableDates"`);
  }
}
