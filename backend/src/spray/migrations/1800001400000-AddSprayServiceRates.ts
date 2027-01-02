import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddSprayServiceRates1800001400000 implements MigrationInterface {
  name = 'AddSprayServiceRates1800001400000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "spray_operator_profiles" ADD COLUMN "serviceRates" jsonb');
    // Match legacySprayRates. Preserve both services when both were advertised.
    await queryRunner.query(`UPDATE "spray_operator_profiles" SET "serviceRates" =
      (CASE WHEN "equipment" ~* 'drone' OR "equipment" !~* '(^|[^[:alnum:]_])(pumps?|petrol[[:space:]_-]*pumps?)([^[:alnum:]_]|$)'
        THEN jsonb_build_object('drone', "ratePerAcre") ELSE '{}'::jsonb END) ||
      (CASE WHEN "equipment" ~* '(^|[^[:alnum:]_])(pumps?|petrol[[:space:]_-]*pumps?)([^[:alnum:]_]|$)'
        THEN jsonb_build_object('petrolPump', "ratePerAcre") ELSE '{}'::jsonb END)`);
    await queryRunner.query(`ALTER TABLE "spray_operator_profiles"
      ALTER COLUMN "serviceRates" SET NOT NULL,
      ADD CONSTRAINT "CHK_spray_profile_service_rates" CHECK (
        jsonb_typeof("serviceRates") = 'object' AND "serviceRates" <> '{}'::jsonb
        AND ("serviceRates" - 'drone' - 'petrolPump') = '{}'::jsonb
        AND (NOT ("serviceRates" ? 'drone') OR
          (jsonb_typeof("serviceRates"->'drone') = 'number' AND ("serviceRates"->>'drone') ~ '^[1-9][0-9]{0,4}$|^100000$'))
        AND (NOT ("serviceRates" ? 'petrolPump') OR
          (jsonb_typeof("serviceRates"->'petrolPump') = 'number' AND ("serviceRates"->>'petrolPump') ~ '^[1-9][0-9]{0,4}$|^100000$'))
      )`);
    // Historical bookings retain their price snapshot. Their service is unknown.
    await queryRunner.query(`ALTER TABLE "spray_bookings" ADD COLUMN "serviceType" varchar(20),
      ADD CONSTRAINT "CHK_spray_booking_service_type" CHECK ("serviceType" IN ('drone', 'petrolPump'))`);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    // Downgrading removes per-service prices and service selections.
    await queryRunner.query(`ALTER TABLE "spray_bookings" DROP CONSTRAINT "CHK_spray_booking_service_type", DROP COLUMN "serviceType"`);
    await queryRunner.query(`ALTER TABLE "spray_operator_profiles" DROP CONSTRAINT "CHK_spray_profile_service_rates", DROP COLUMN "serviceRates"`);
  }
}
