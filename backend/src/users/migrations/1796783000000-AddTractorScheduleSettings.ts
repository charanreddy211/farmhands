import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTractorScheduleSettings1796783000000 implements MigrationInterface {
  name = 'AddTractorScheduleSettings1796783000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorOnlineStartTime" varchar(5) NOT NULL DEFAULT '06:00'`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorOnlineEndTime" varchar(5) NOT NULL DEFAULT '18:00'`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorTravelBufferMinutes" integer NOT NULL DEFAULT 30`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorInRepair" boolean NOT NULL DEFAULT false`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorInRepair"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorTravelBufferMinutes"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorOnlineEndTime"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorOnlineStartTime"`);
  }
}
