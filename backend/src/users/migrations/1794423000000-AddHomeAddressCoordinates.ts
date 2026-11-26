import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddHomeAddressCoordinates1794423000000 implements MigrationInterface {
  name = 'AddHomeAddressCoordinates1794423000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN "homeLatitude" double precision,
      ADD COLUMN "homeLongitude" double precision
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "users" DROP COLUMN "homeLongitude", DROP COLUMN "homeLatitude"`);
  }
}
