import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRequestFarmLocationSnapshot1800000500000 implements MigrationInterface {
  name = 'AddRequestFarmLocationSnapshot1800000500000';
  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "labour_requests" ADD COLUMN IF NOT EXISTS "farmLocationSnapshot" jsonb');
  }
  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "labour_requests" DROP COLUMN IF EXISTS "farmLocationSnapshot"');
  }
}
