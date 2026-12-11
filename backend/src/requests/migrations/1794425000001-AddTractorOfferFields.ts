import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTractorOfferFields1794425000001 implements MigrationInterface {
  name = 'AddTractorOfferFields1794425000001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "labour_requests" ADD COLUMN IF NOT EXISTS "serviceType" character varying(20) NOT NULL DEFAULT 'labour'`);
    await queryRunner.query(`ALTER TABLE "labour_requests" ADD COLUMN IF NOT EXISTS "startAt" timestamptz`);
    await queryRunner.query(`ALTER TABLE "labour_requests" ADD COLUMN IF NOT EXISTS "durationHours" integer`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "labour_requests" DROP COLUMN IF EXISTS "durationHours"`);
    await queryRunner.query(`ALTER TABLE "labour_requests" DROP COLUMN IF EXISTS "startAt"`);
    await queryRunner.query(`ALTER TABLE "labour_requests" DROP COLUMN IF EXISTS "serviceType"`);
  }
}
