import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateAdminStaff1800000600000 implements MigrationInterface {
  name = 'CreateAdminStaff1800000600000';
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "admin_staff" (
      "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      "email" varchar(254) NOT NULL UNIQUE,
      "passwordHash" text NOT NULL,
      "role" varchar(20) NOT NULL CHECK ("role" IN ('admin','support','verifier','analyst')),
      "enabled" boolean NOT NULL DEFAULT true,
      "createdAt" timestamptz NOT NULL DEFAULT now(),
      CHECK ("email" = lower(trim("email")))
    )`);
    await q.query(`CREATE TABLE "admin_sessions" (
      "tokenHash" varchar(64) PRIMARY KEY,
      "staffId" uuid NOT NULL REFERENCES "admin_staff"("id") ON DELETE CASCADE,
      "expiresAt" timestamptz NOT NULL
    )`);
    await q.query('CREATE INDEX "IDX_admin_sessions_staff" ON "admin_sessions" ("staffId")');
  }
  async down(q: QueryRunner): Promise<void> {
    await q.query('DROP TABLE "admin_sessions"');
    await q.query('DROP TABLE "admin_staff"');
  }
}
