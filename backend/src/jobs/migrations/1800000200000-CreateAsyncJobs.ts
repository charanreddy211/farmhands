import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAsyncJobs1800000200000 implements MigrationInterface {
  name = 'CreateAsyncJobs1800000200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "async_jobs" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "jobKey" character varying(160) NOT NULL,
        "type" character varying(120) NOT NULL,
        "payload" jsonb NOT NULL DEFAULT '{}'::jsonb,
        "status" character varying(20) NOT NULL DEFAULT 'pending',
        "attemptCount" integer NOT NULL DEFAULT 0,
        "runAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "lockedUntil" TIMESTAMPTZ,
        "lastError" text,
        "completedAt" TIMESTAMPTZ,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_async_jobs_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_async_jobs_job_key" UNIQUE ("jobKey"),
        CONSTRAINT "CHK_async_jobs_status" CHECK ("status" IN ('pending', 'processing', 'completed', 'failed'))
      )
    `);
    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_async_jobs_due"
      ON "async_jobs" ("status", "runAt")
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_async_jobs_due"');
    await queryRunner.query('DROP TABLE IF EXISTS "async_jobs"');
  }
}
