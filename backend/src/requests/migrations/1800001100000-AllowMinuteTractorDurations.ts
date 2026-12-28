import type { MigrationInterface, QueryRunner } from 'typeorm';

export class AllowMinuteTractorDurations1800001100000 implements MigrationInterface {
  name = 'AllowMinuteTractorDurations1800001100000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "labour_requests" ALTER COLUMN "durationHours" TYPE double precision USING "durationHours"::double precision`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    const rows: Array<{ count: string }> = await queryRunner.query(`SELECT count(*) FROM "labour_requests" WHERE "durationHours" <> trunc("durationHours")`);
    if (Number(rows[0]?.count) > 0) throw new Error('Cannot revert while fractional-hour bookings exist.');
    await queryRunner.query(`ALTER TABLE "labour_requests" ALTER COLUMN "durationHours" TYPE integer USING "durationHours"::integer`);
  }
}
