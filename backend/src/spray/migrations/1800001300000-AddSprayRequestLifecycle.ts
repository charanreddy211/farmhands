import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSprayRequestLifecycle1800001300000 implements MigrationInterface {
  name = 'AddSprayRequestLifecycle1800001300000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "spray_bookings"
      DROP CONSTRAINT IF EXISTS "spray_bookings_status_check",
      ADD COLUMN "expiresAt" timestamptz,
      ADD COLUMN "respondedAt" timestamptz`);
    // Preserve existing confirmed and cancelled bookings.
    await queryRunner.query(`UPDATE "spray_bookings" SET "expiresAt" = "createdAt"`);
    await queryRunner.query(`ALTER TABLE "spray_bookings"
      ALTER COLUMN "expiresAt" SET NOT NULL,
      ALTER COLUMN "expiresAt" SET DEFAULT now(),
      ALTER COLUMN "status" SET DEFAULT 'pending',
      ADD CONSTRAINT "CHK_spray_booking_status" CHECK ("status" IN ('pending','confirmed','declined','expired','cancelled'))`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_spray_booking_active_slot"`);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_spray_booking_active_slot"
      ON "spray_bookings" ("operatorId", "startAt") WHERE "status" IN ('pending','confirmed')`);
    await queryRunner.query(`CREATE INDEX "IDX_spray_booking_pending_expiry" ON "spray_bookings" ("expiresAt") WHERE "status" = 'pending'`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_spray_booking_pending_expiry"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "UQ_spray_booking_active_slot"`);
    await queryRunner.query(`ALTER TABLE "spray_bookings" DROP CONSTRAINT "CHK_spray_booking_status"`);
    await queryRunner.query(`UPDATE "spray_bookings" SET "status" = 'cancelled' WHERE "status" IN ('pending','declined','expired')`);
    await queryRunner.query(`ALTER TABLE "spray_bookings"
      ALTER COLUMN "status" SET DEFAULT 'confirmed',
      DROP COLUMN "expiresAt", DROP COLUMN "respondedAt",
      ADD CONSTRAINT "spray_bookings_status_check" CHECK ("status" IN ('confirmed','cancelled'))`);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_spray_booking_active_slot"
      ON "spray_bookings" ("operatorId", "startAt") WHERE "status" = 'confirmed'`);
  }
}
