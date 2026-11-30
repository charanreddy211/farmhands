import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateBookingMessages1785081700000 implements MigrationInterface {
  name = 'CreateBookingMessages1785081700000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "booking_messages" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "requestId" uuid NOT NULL,
        "workerId" uuid NOT NULL,
        "senderId" uuid NOT NULL,
        "message" text NOT NULL,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_booking_messages_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_booking_messages_request_worker" FOREIGN KEY ("requestId", "workerId")
          REFERENCES "bookings"("requestId", "workerId") ON DELETE CASCADE,
        CONSTRAINT "FK_booking_messages_sender" FOREIGN KEY ("senderId")
          REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_booking_messages_booking_created" ON "booking_messages" ("requestId", "workerId", "createdAt")`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_booking_messages_booking_created"');
    await queryRunner.query('DROP TABLE IF EXISTS "booking_messages"');
  }
}
