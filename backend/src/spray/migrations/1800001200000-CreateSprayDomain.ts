import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateSprayDomain1800001200000 implements MigrationInterface {
  name = 'CreateSprayDomain1800001200000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE TABLE "spray_operator_profiles" (
      "userId" uuid PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
      "area" varchar(160) NOT NULL,
      "serviceRadiusKm" integer NOT NULL CHECK ("serviceRadiusKm" BETWEEN 1 AND 500),
      "ratePerAcre" integer NOT NULL CHECK ("ratePerAcre" BETWEEN 1 AND 100000),
      "equipment" varchar(160) NOT NULL,
      "available" boolean NOT NULL DEFAULT false
    )`);
    await queryRunner.query(`CREATE TABLE "spray_bookings" (
      "id" uuid PRIMARY KEY DEFAULT uuid_generate_v4(),
      "operatorId" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
      "farmerId" uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
      "farmerName" varchar(160) NOT NULL,
      "startAt" timestamptz NOT NULL,
      "endAt" timestamptz NOT NULL CHECK ("endAt" > "startAt"),
      "areaAcres" double precision NOT NULL CHECK ("areaAcres" > 0),
      "location" jsonb NOT NULL,
      "crop" varchar(80) NOT NULL,
      "notes" varchar(500) NOT NULL DEFAULT '',
      "ratePerAcre" integer NOT NULL,
      "status" varchar(20) NOT NULL DEFAULT 'confirmed' CHECK ("status" IN ('confirmed', 'cancelled')),
      "cancelledBy" uuid,
      "cancelledAt" timestamptz,
      "idempotencyKey" varchar(200) NOT NULL,
      "requestHash" varchar(64) NOT NULL,
      "createdAt" timestamptz NOT NULL DEFAULT now()
    )`);
    await queryRunner.query(`CREATE INDEX "IDX_spray_bookings_operator_start" ON "spray_bookings" ("operatorId", "startAt")`);
    await queryRunner.query(`CREATE INDEX "IDX_spray_bookings_farmer" ON "spray_bookings" ("farmerId", "createdAt")`);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_spray_booking_active_slot" ON "spray_bookings" ("operatorId", "startAt") WHERE "status" = 'confirmed'`);
    await queryRunner.query(`CREATE UNIQUE INDEX "UQ_spray_booking_idempotency" ON "spray_bookings" ("farmerId", "idempotencyKey")`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DROP TABLE "spray_bookings"');
    await queryRunner.query('DROP TABLE "spray_operator_profiles"');
  }
}

