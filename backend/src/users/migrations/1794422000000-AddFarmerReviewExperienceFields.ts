import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddFarmerReviewExperienceFields1794422000000 implements MigrationInterface {
  name = 'AddFarmerReviewExperienceFields1794422000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "farmer_reviews"
      ADD COLUMN "paymentStatus" character varying(20),
      ADD COLUMN "tags" text[] NOT NULL DEFAULT '{}'
    `);
    await queryRunner.query(`
      ALTER TABLE "farmer_reviews"
      ADD CONSTRAINT "CHK_farmer_reviews_payment_status"
      CHECK ("paymentStatus" IS NULL OR "paymentStatus" IN ('paid', 'not_paid'))
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "farmer_reviews" DROP CONSTRAINT "CHK_farmer_reviews_payment_status"`);
    await queryRunner.query(`ALTER TABLE "farmer_reviews" DROP COLUMN "tags", DROP COLUMN "paymentStatus"`);
  }
}
