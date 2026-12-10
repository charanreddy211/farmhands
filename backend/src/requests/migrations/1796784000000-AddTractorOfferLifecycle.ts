import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTractorOfferLifecycle1796784000000 implements MigrationInterface {
  name = 'AddTractorOfferLifecycle1796784000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "request_recipients" ADD COLUMN IF NOT EXISTS "dispatchOrder" integer NOT NULL DEFAULT 0`);
    await queryRunner.query(`ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "tractorProgress" character varying(20)`);
    await queryRunner.query(`
      UPDATE "bookings"
      SET "tractorProgress" = 'accepted'
      WHERE "status" = 'confirmed'
        AND "requestId" IN (
          SELECT "id" FROM "labour_requests" WHERE "serviceType" = 'tractor'
        )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`UPDATE "request_recipients" SET "status" = 'pending' WHERE "status" = 'queued'`);
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "tractorProgress"`);
    await queryRunner.query(`ALTER TABLE "request_recipients" DROP COLUMN IF EXISTS "dispatchOrder"`);
  }
}
