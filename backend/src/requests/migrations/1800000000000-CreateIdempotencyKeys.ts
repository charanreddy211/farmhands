import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateIdempotencyKeys1800000000000 implements MigrationInterface {
  name = 'CreateIdempotencyKeys1800000000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "idempotency_keys" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "userId" uuid NOT NULL,
        "scope" character varying(100) NOT NULL,
        "key" character varying(200) NOT NULL,
        "requestHash" character varying(64) NOT NULL,
        "status" character varying(20) NOT NULL DEFAULT 'processing',
        "responseBody" jsonb,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "completedAt" TIMESTAMPTZ,
        "processingUntil" TIMESTAMPTZ,
        CONSTRAINT "PK_idempotency_keys_id" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_idempotency_keys_user_scope_key" UNIQUE ("userId", "scope", "key"),
        CONSTRAINT "CHK_idempotency_keys_status" CHECK ("status" IN ('processing', 'completed')),
        CONSTRAINT "FK_idempotency_keys_user" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(`ALTER TABLE "idempotency_keys" ADD COLUMN IF NOT EXISTS "processingUntil" TIMESTAMPTZ`);
    await queryRunner.query(`CREATE INDEX IF NOT EXISTS "IDX_idempotency_keys_created_at" ON "idempotency_keys" ("createdAt")`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_idempotency_keys_created_at"');
    await queryRunner.query('DROP TABLE IF EXISTS "idempotency_keys"');
  }
}
