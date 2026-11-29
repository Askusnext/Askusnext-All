import { MigrationInterface, QueryRunner } from 'typeorm';

/** Vehicle type, accident covers and plan duration of an insurance work item. Nullable: older rows have no type. */
export class AddInsuranceVehicleType1796500000000 implements MigrationInterface {
  name = 'AddInsuranceVehicleType1796500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."insurance_details"
      ADD COLUMN IF NOT EXISTS "vehicle_type" character varying(20),
      ADD COLUMN IF NOT EXISTS "accident_covers" text array NOT NULL DEFAULT '{}',
      ADD COLUMN IF NOT EXISTS "plan_duration_years" smallint`);
    await q.query(`ALTER TABLE "solutions"."insurance_details" DROP CONSTRAINT IF EXISTS "CHK_insurance_details_vehicle_type"`);
    await q.query(`ALTER TABLE "solutions"."insurance_details" ADD CONSTRAINT "CHK_insurance_details_vehicle_type" CHECK ("vehicle_type" IN ('Car', 'Bike', 'Auto', 'Commercial'))`);
    await q.query(`ALTER TABLE "solutions"."insurance_details" DROP CONSTRAINT IF EXISTS "CHK_insurance_details_duration"`);
    await q.query(`ALTER TABLE "solutions"."insurance_details" ADD CONSTRAINT "CHK_insurance_details_duration" CHECK ("plan_duration_years" BETWEEN 1 AND 3)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."insurance_details" DROP COLUMN IF EXISTS "plan_duration_years", DROP COLUMN IF EXISTS "accident_covers", DROP COLUMN IF EXISTS "vehicle_type"`);
  }
}
