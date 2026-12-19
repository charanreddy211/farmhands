import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddRequestTractorServiceMode1797700000000 implements MigrationInterface {
    name = 'AddRequestTractorServiceMode1797700000000';

    async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query('ALTER TABLE "labour_requests" ADD COLUMN IF NOT EXISTS "tractorServiceMode" character varying(20)');
    }

    async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query('ALTER TABLE "labour_requests" DROP COLUMN IF EXISTS "tractorServiceMode"');
    }
}