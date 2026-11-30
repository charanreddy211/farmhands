import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddOnboardingFields1761331800000 implements MigrationInterface {
  name = 'AddOnboardingFields1761331800000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "preferredLanguage" character varying(5) NOT NULL DEFAULT 'en'`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "onboardingComplete" boolean NOT NULL DEFAULT false`);
    await queryRunner.query(`
      UPDATE "users"
      SET "onboardingComplete" = true
      WHERE cardinality("roles") > 0 AND "firstName" <> ''
    `);
    await queryRunner.query(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'CHK_users_preferred_language') THEN
          ALTER TABLE "users"
          ADD CONSTRAINT "CHK_users_preferred_language" CHECK ("preferredLanguage" IN ('en', 'kn'));
        END IF;
      END $$
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "CHK_users_preferred_language"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "onboardingComplete"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "preferredLanguage"`);
  }
}
