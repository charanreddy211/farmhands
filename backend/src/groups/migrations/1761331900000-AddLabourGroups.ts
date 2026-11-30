import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddLabourGroups1761331900000 implements MigrationInterface {
  name = 'AddLabourGroups1761331900000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "labour_groups" (
        "leaderId" uuid NOT NULL,
        "name" character varying(100) NOT NULL,
        "memberNames" text array NOT NULL DEFAULT '{}',
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_labour_groups" PRIMARY KEY ("leaderId"),
        CONSTRAINT "FK_labour_groups_leader" FOREIGN KEY ("leaderId")
          REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "peopleCount" integer NOT NULL DEFAULT 1`);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_bookings_people_count') THEN
          ALTER TABLE "bookings" ADD CONSTRAINT "CHK_bookings_people_count" CHECK ("peopleCount" > 0);
        END IF;
      END $$
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "bookings" DROP CONSTRAINT IF EXISTS "CHK_bookings_people_count"`);
    await queryRunner.query(`ALTER TABLE "bookings" DROP COLUMN IF EXISTS "peopleCount"`);
    await queryRunner.query(`DROP TABLE IF EXISTS "labour_groups"`);
  }
}
