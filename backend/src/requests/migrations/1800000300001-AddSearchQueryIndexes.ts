import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSearchQueryIndexes1800000300001 implements MigrationInterface {
  name = 'AddSearchQueryIndexes1800000300001';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE INDEX IF NOT EXISTS "IDX_bookings_worker_status" ON "bookings" ("workerId", "status")');
    await queryRunner.query('CREATE INDEX IF NOT EXISTS "IDX_bookings_farmer_status" ON "bookings" ("farmerId", "status")');
    await queryRunner.query('CREATE INDEX IF NOT EXISTS "IDX_labour_requests_farmer_dates" ON "labour_requests" ("farmerId", "startDate", "endDate")');
    await queryRunner.query('CREATE INDEX IF NOT EXISTS "IDX_labour_requests_service_dates_status" ON "labour_requests" ("serviceType", "startDate", "endDate", "status")');
    await queryRunner.query('CREATE INDEX IF NOT EXISTS "IDX_request_recipients_worker_status" ON "request_recipients" ("workerId", "status")');
    await queryRunner.query('CREATE INDEX IF NOT EXISTS "IDX_request_recipients_request_status" ON "request_recipients" ("requestId", "status")');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_request_recipients_request_status"');
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_request_recipients_worker_status"');
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_labour_requests_service_dates_status"');
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_labour_requests_farmer_dates"');
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_bookings_farmer_status"');
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_bookings_worker_status"');
  }
}
