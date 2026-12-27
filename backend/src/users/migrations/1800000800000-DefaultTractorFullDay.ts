import { MigrationInterface, QueryRunner } from 'typeorm';

export class DefaultTractorFullDay1800000800000 implements MigrationInterface {
  name = 'DefaultTractorFullDay1800000800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "tractorOnlineStartTime" SET DEFAULT '00:00'`);
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "tractorOnlineEndTime" SET DEFAULT '24:00'`);
    // Upgrade the previous default window while retaining other custom schedules.
    await queryRunner.query(`UPDATE "users" SET "tractorOnlineStartTime" = '00:00', "tractorOnlineEndTime" = '24:00'
      WHERE "tractorOnlineStartTime" = '06:00' AND "tractorOnlineEndTime" = '18:00'`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "tractorOnlineStartTime" SET DEFAULT '06:00'`);
    await queryRunner.query(`ALTER TABLE "users" ALTER COLUMN "tractorOnlineEndTime" SET DEFAULT '18:00'`);
    // Existing schedules may have been edited since migration. Leave them intact.
  }
}
