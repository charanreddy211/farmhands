import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddLabourAvailabilityCalendar1761331200000 implements MigrationInterface {
  name = 'AddLabourAvailabilityCalendar1761331200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "labourTravelRadius" integer`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "labourAvailableDates" date array NOT NULL DEFAULT '{}'`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "labourAvailableDates"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "labourTravelRadius"`);
  }
}
