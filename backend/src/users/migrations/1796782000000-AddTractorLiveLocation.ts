import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddTractorLiveLocation1796782000000 implements MigrationInterface {
  name = 'AddTractorLiveLocation1796782000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorCurrentLatitude" double precision`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorCurrentLongitude" double precision`);
    await queryRunner.query(`ALTER TABLE "users" ADD COLUMN IF NOT EXISTS "tractorLocationUpdatedAt" timestamptz`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorLocationUpdatedAt"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorCurrentLongitude"`);
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "tractorCurrentLatitude"`);
  }
}
