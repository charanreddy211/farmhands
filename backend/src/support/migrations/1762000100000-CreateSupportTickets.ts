import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSupportTickets1762000100000 implements MigrationInterface {
  name = 'CreateSupportTickets1762000100000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "support_tickets" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "requesterId" uuid NOT NULL,
        "subject" character varying(120) NOT NULL,
        "message" text NOT NULL,
        "status" character varying(20) NOT NULL DEFAULT 'open',
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_support_tickets_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_support_tickets_requester" FOREIGN KEY ("requesterId") REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query('CREATE INDEX IF NOT EXISTS "IDX_support_tickets_requester_created" ON "support_tickets" ("requesterId", "createdAt")');
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE IF EXISTS "support_tickets"');
  }
}
