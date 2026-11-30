import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFarmerReviewExperienceFields1794422000000 implements MigrationInterface {
  name = 'AddFarmerReviewExperienceFields1794422000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "farmer_reviews"
      ADD COLUMN IF NOT EXISTS "paymentStatus" character varying(20),
      ADD COLUMN IF NOT EXISTS "tags" text[] NOT NULL DEFAULT '{}'
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_farmer_reviews_payment_status') THEN
          ALTER TABLE "farmer_reviews"
          ADD CONSTRAINT "CHK_farmer_reviews_payment_status"
          CHECK ("paymentStatus" IS NULL OR "paymentStatus" IN ('paid', 'not_paid'));
        END IF;
      END $$
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "farmer_reviews" DROP CONSTRAINT IF EXISTS "CHK_farmer_reviews_payment_status"`);
    await queryRunner.query(`ALTER TABLE "farmer_reviews" DROP COLUMN IF EXISTS "tags", DROP COLUMN IF EXISTS "paymentStatus"`);
  }
}
