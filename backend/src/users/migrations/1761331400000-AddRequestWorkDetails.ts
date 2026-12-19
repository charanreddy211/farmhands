import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRequestWorkDetails1761331400000 implements MigrationInterface {
  name = 'AddRequestWorkDetails1761331400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "labour_requests" ADD COLUMN IF NOT EXISTS "workType" text NOT NULL DEFAULT ''`);
    await queryRunner.query(`ALTER TABLE "labour_requests" ADD COLUMN IF NOT EXISTS "crop" text NOT NULL DEFAULT ''`);
    await queryRunner.query(`ALTER TABLE "labour_requests" ADD COLUMN IF NOT EXISTS "farmLocationId" character varying(80)`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "labour_requests" DROP COLUMN IF EXISTS "farmLocationId"`);
    await queryRunner.query(`ALTER TABLE "labour_requests" DROP COLUMN IF EXISTS "crop"`);
    await queryRunner.query(`ALTER TABLE "labour_requests" DROP COLUMN IF EXISTS "workType"`);
  }
}
