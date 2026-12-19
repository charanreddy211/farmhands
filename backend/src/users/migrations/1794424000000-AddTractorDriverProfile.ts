import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTractorDriverProfile1794424000000 implements MigrationInterface {
  name = 'AddTractorDriverProfile1794424000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorServiceMode" character varying(20)`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorBrand" character varying(80) NOT NULL DEFAULT ''`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorModel" character varying(120) NOT NULL DEFAULT ''`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorHorsepower" character varying(20) NOT NULL DEFAULT ''`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorAttachments" text[] NOT NULL DEFAULT '{}'`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorRateType" character varying(10)`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorRate" integer`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorTravelRadius" integer`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorLicenceStatus" character varying(20) NOT NULL DEFAULT 'not_added'`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorIdStatus" character varying(20) NOT NULL DEFAULT 'not_added'`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorIdStatus"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorLicenceStatus"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorTravelRadius"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorRate"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorRateType"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorAttachments"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorHorsepower"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorModel"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorBrand"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorServiceMode"`);
  }
}
