import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddLabourProfileFields1761330900000 implements MigrationInterface {
  name = 'AddLabourProfileFields1761330900000';

  async up(queryRunner: QueryRunner): Promise<void> {
    // The production database may already contain these columns when an older
    // deploy created them before the migration was recorded. Keep startup
    // migrations safe and let TypeORM record this migration normally.
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "labourSkills" text array NOT NULL DEFAULT '{}'`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "labourArea" text NOT NULL DEFAULT ''`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "labourDailyRate" integer`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "labourAvailable" boolean NOT NULL DEFAULT false`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "labourAvailable"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "labourDailyRate"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "labourArea"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "labourSkills"`);
  }
}
