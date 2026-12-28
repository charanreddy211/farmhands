import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTractorProgressUpdatedAt1800001000000 implements MigrationInterface {
  name = 'AddTractorProgressUpdatedAt1800001000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "tractorProgressUpdatedAt" timestamptz`);
    // Only confirmation has a known historical timestamp.
    await queryRunner.query(`UPDATE "bookings" SET "tractorProgressUpdatedAt" = "confirmedAt"
      WHERE "tractorProgress" = 'accepted' AND "tractorProgressUpdatedAt" IS NULL`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "tractorProgressUpdatedAt"`);
  }
}
