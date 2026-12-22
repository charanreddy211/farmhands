import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddWorkerSearchIndexes1800000300000 implements MigrationInterface {
  name = 'AddWorkerSearchIndexes1800000300000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_users_labour_search"
      ON "users" ("labourAvailable", "labourLatitude", "labourLongitude")
      WHERE "labourAvailable" = true
        AND "labourLatitude" IS NOT NULL
        AND "labourLongitude" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_users_tractor_live_search"
      ON "users" ("tractorOnline", "tractorInRepair", "tractorLocationUpdatedAt", "tractorCurrentLatitude", "tractorCurrentLongitude")
      WHERE "tractorOnline" = true
        AND "tractorInRepair" = false
        AND "tractorCurrentLatitude" IS NOT NULL
        AND "tractorCurrentLongitude" IS NOT NULL
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_users_tractor_scheduled_search"
      ON "users" ("tractorServiceMode", "tractorInRepair", "labourLatitude", "labourLongitude")
      WHERE "tractorServiceMode" IS NOT NULL
        AND "tractorInRepair" = false
        AND ("labourLatitude" IS NOT NULL OR "homeLatitude" IS NOT NULL)
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_users_tractor_scheduled_search"');
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_users_tractor_live_search"');
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_users_labour_search"');
  }
}
