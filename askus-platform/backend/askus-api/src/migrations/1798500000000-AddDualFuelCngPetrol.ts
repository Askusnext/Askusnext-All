import { MigrationInterface, QueryRunner } from 'typeorm';

/** Dual-fuel vehicles (CNG + Petrol): widen the fuel column if needed and the rule that lists the fuels. */
export class AddDualFuelCngPetrol1798500000000 implements MigrationInterface {
  name = 'AddDualFuelCngPetrol1798500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."insurance_details" ALTER COLUMN "fuel_type" TYPE character varying(20)`);
    await q.query(`ALTER TABLE "solutions"."insurance_details" DROP CONSTRAINT IF EXISTS "CHK_insurance_details_fuel"`);
    await q.query(`ALTER TABLE "solutions"."insurance_details" DROP CONSTRAINT IF EXISTS "CHK_insurance_details_fuel_v2"`);
    await q.query(`ALTER TABLE "solutions"."insurance_details" ADD CONSTRAINT "CHK_insurance_details_fuel_v2"
      CHECK ("fuel_type" IN ('Petrol', 'Diesel', 'Electric', 'CNG', 'CNG + Petrol', 'Hybrid', 'LPG'))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    // The wider list stays: narrowing it would fail on any dual-fuel row.
  }
}
