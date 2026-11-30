import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateFarmerReviews1794421000000 implements MigrationInterface {
  name = 'CreateFarmerReviews1794421000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "farmer_reviews" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "requestId" uuid NOT NULL,
        "workerId" uuid NOT NULL,
        "farmerId" uuid NOT NULL,
        "rating" integer NOT NULL,
        "comment" text NOT NULL DEFAULT '',
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_farmer_reviews_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_farmer_reviews_rating" CHECK ("rating" >= 1 AND "rating" <= 5),
        CONSTRAINT "FK_farmer_reviews_booking" FOREIGN KEY ("requestId", "workerId")
          REFERENCES "bookings"("requestId", "workerId") ON DELETE CASCADE,
        CONSTRAINT "FK_farmer_reviews_farmer" FOREIGN KEY ("farmerId")
          REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS "IDX_farmer_reviews_booking" ON "farmer_reviews" ("requestId", "workerId")
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_farmer_reviews_farmer_created" ON "farmer_reviews" ("farmerId", "createdAt")
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_farmer_reviews_farmer_created"`);
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_farmer_reviews_booking"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "farmer_reviews"`);
  }
}
