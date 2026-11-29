import { MigrationInterface, QueryRunner } from 'typeorm';

/** Car accessory covers, more vehicle and previous-policy details, and Standalone OD cover. New columns are nullable. */
export class AddInsurancePolicyDetails1796600000000 implements MigrationInterface {
  name = 'AddInsurancePolicyDetails1796600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."insurance_details"
      ADD COLUMN IF NOT EXISTS "accessory_covers" text array NOT NULL DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS "vehicle_usage" character varying(10),
      ADD COLUMN IF NOT EXISTS "variant" character varying(80),
      ADD COLUMN IF NOT EXISTS "registration_date" date,
      ADD COLUMN IF NOT EXISTS "manufacture_month" character varying(7),
      ADD COLUMN IF NOT EXISTS "tp_expiry_date" date,
      ADD COLUMN IF NOT EXISTS "claim_made" boolean,
      ADD COLUMN IF NOT EXISTS "owner_type" character varying(12),
      ADD COLUMN IF NOT EXISTS "ownership_transfer" boolean`);
    const checks: [string, string][] = [
      ['CHK_insurance_details_usage', `"vehicle_usage" IN ('Private', 'Taxi')`],
      ['CHK_insurance_details_owner_type', `"owner_type" IN ('Individual', 'Corporate')`],
      ['CHK_insurance_details_manufacture', `"manufacture_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`],
      // New names: dev databases (synchronize) only notice a changed rule when its name changes.
      ['CHK_insurance_details_cover_v2', `"new_cover_type" IN ('Comprehensive', 'Third Party', 'Standalone OD')`],
      ['CHK_insurance_details_idv_required', `"new_cover_type" = 'Third Party' OR "new_idv" IS NOT NULL`],
    ];
    // Replaced: Standalone OD is a cover now, and like Comprehensive it needs an IDV.
    for (const old of ['CHK_insurance_details_cover', 'CHK_insurance_details_comprehensive_idv']) {
      await q.query(`ALTER TABLE "solutions"."insurance_details" DROP CONSTRAINT IF EXISTS "${old}"`);
    }
    for (const [name, rule] of checks) {
      await q.query(`ALTER TABLE "solutions"."insurance_details" DROP CONSTRAINT IF EXISTS "${name}"`);
      await q.query(`ALTER TABLE "solutions"."insurance_details" ADD CONSTRAINT "${name}" CHECK (${rule})`);
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    // The wider cover list stays: narrowing it would fail on any Standalone OD row.
    await q.query(`ALTER TABLE "solutions"."insurance_details" DROP COLUMN IF EXISTS "ownership_transfer", DROP COLUMN IF EXISTS "owner_type",
      DROP COLUMN IF EXISTS "claim_made", DROP COLUMN IF EXISTS "tp_expiry_date", DROP COLUMN IF EXISTS "manufacture_month",
      DROP COLUMN IF EXISTS "registration_date", DROP COLUMN IF EXISTS "variant", DROP COLUMN IF EXISTS "vehicle_usage", DROP COLUMN IF EXISTS "accessory_covers"`);
  }
}
