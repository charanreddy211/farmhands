import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateNotificationOutbox1800000100000 implements MigrationInterface {
  name = 'CreateNotificationOutbox1800000100000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "notification_outbox" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "recipientIds" uuid[] NOT NULL,
        "payload" jsonb NOT NULL,
        "status" character varying(20) NOT NULL DEFAULT 'pending',
        "attemptCount" integer NOT NULL DEFAULT 0,
        "nextAttemptAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "lockedUntil" TIMESTAMPTZ,
        "lastError" text,
        "sentAt" TIMESTAMPTZ,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_notification_outbox_id" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_notification_outbox_status" CHECK ("status" IN ('pending', 'processing', 'sent', 'failed'))
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_notification_outbox_due"
      ON "notification_outbox" ("status", "nextAttemptAt")
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_notification_outbox_due"');
    await queryRunner.query('DROP TABLE IF EXISTS "notification_outbox"');
  }
}
