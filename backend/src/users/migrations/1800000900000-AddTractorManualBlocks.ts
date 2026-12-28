import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTractorManualBlocks1800000900000 implements MigrationInterface {
  name = 'AddTractorManualBlocks1800000900000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorManualBlocks" jsonb NOT NULL DEFAULT '[]'::jsonb`);
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorManualBlocks"`);
  }
}
