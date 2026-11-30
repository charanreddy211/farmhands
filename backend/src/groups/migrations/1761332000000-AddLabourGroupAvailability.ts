import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddLabourGroupAvailability1761332000000 implements MigrationInterface {
  name = 'AddLabourGroupAvailability1761332000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "labour_groups" ADD COLUMN IF NOT EXISTS "availableMemberNames" text array`);
    await queryRunner.query(`ALTER TABLE "labour_groups" ADD COLUMN IF NOT EXISTS "workAsGroup" boolean NOT NULL DEFAULT true`);
    await queryRunner.query(`UPDATE "labour_groups" SET "availableMemberNames" = "memberNames"`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "labour_groups" DROP COLUMN IF EXISTS "workAsGroup"`);
    await queryRunner.query(`ALTER TABLE "labour_groups" DROP COLUMN IF EXISTS "availableMemberNames"`);
  }
}
