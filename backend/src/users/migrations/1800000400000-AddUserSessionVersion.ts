import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AddUserSessionVersion1800000400000 implements MigrationInterface {
  name = 'AddUserSessionVersion1800000400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
      ADD COLUMN IF NOT EXISTS "sessionVersion" integer NOT NULL DEFAULT 0
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "users" DROP COLUMN IF EXISTS "sessionVersion"');
  }
}
