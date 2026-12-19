import { MigrationInterface, QueryRunner } from 'typeorm';

/** Voluntary deductible (INR) and discount (%) wanted on the new cover of an insurance work item. Nullable: older rows have neither. */
export class AddInsuranceDeductibleDiscount1798900000000 implements MigrationInterface {
  name = 'AddInsuranceDeductibleDiscount1798900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."insurance_details"
      ADD COLUMN IF NOT EXISTS "voluntary_deductible" integer,
      ADD COLUMN IF NOT EXISTS "discount_percent" smallint`);
    await q.query(`ALTER TABLE "solutions"."insurance_details" DROP CONSTRAINT IF EXISTS "CHK_insurance_details_deductible"`);
    await q.query(`ALTER TABLE "solutions"."insurance_details" ADD CONSTRAINT "CHK_insurance_details_deductible" CHECK ("voluntary_deductible" IN (0, 500, 750, 1000, 1500, 2000, 2500, 3000))`);
    await q.query(`ALTER TABLE "solutions"."insurance_details" DROP CONSTRAINT IF EXISTS "CHK_insurance_details_discount"`);
    await q.query(`ALTER TABLE "solutions"."insurance_details" ADD CONSTRAINT "CHK_insurance_details_discount" CHECK ("discount_percent" BETWEEN 0 AND 100)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."insurance_details" DROP COLUMN IF EXISTS "discount_percent", DROP COLUMN IF EXISTS "voluntary_deductible"`);
  }
}
