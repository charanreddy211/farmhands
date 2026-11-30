import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateExpoPushTokens1785081600000 implements MigrationInterface {
  name = 'CreateExpoPushTokens1785081600000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "expo_push_tokens" (
        "token" character varying(255) NOT NULL,
        "userId" uuid NOT NULL,
        "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_expo_push_tokens_token" PRIMARY KEY ("token"),
        CONSTRAINT "FK_expo_push_tokens_userId" FOREIGN KEY ("userId")
          REFERENCES "users"("id") ON DELETE CASCADE
      )
    `);
    await queryRunner.query(
      'CREATE INDEX IF NOT EXISTS "IDX_expo_push_tokens_userId" ON "expo_push_tokens" ("userId")',
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP INDEX IF EXISTS "IDX_expo_push_tokens_userId"');
    await queryRunner.query('DROP TABLE IF EXISTS "expo_push_tokens"');
  }
}
