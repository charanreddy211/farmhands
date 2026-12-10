import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTractorOnlineStatus1794425000000 implements MigrationInterface {
  name = 'AddTractorOnlineStatus1794425000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorOnline" boolean NOT NULL DEFAULT false`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorOnline"`);
  }
}
