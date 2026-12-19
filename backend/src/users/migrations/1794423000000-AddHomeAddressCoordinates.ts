import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddHomeAddressCoordinates1794423000000 implements MigrationInterface {
  name = 'AddHomeAddressCoordinates1794423000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "homeLatitude" double precision,
      ADD COLUMN IF NOT EXISTS "homeLongitude" double precision
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN IF EXISTS "homeLongitude", DROP COLUMN IF EXISTS "homeLatitude"`);
  }
}
