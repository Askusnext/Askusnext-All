import { MigrationInterface, QueryRunner } from 'typeorm';

/** Commercial vehicles are used for goods, passengers or other work: widen the usage column and its rule. */
export class AddCommercialUsages1798400000000 implements MigrationInterface {
  name = 'AddCommercialUsages1798400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."insurance_details" ALTER COLUMN "vehicle_usage" TYPE character varying(20)`);
    await q.query(`ALTER TABLE "solutions"."insurance_details" DROP CONSTRAINT IF EXISTS "CHK_insurance_details_usage"`);
    await q.query(`ALTER TABLE "solutions"."insurance_details" DROP CONSTRAINT IF EXISTS "CHK_insurance_details_usage_v2"`);
    await q.query(`ALTER TABLE "solutions"."insurance_details" ADD CONSTRAINT "CHK_insurance_details_usage_v2"
      CHECK ("vehicle_usage" IN ('Private', 'Taxi', 'Goods Carrying', 'Passenger Carrying', 'Miscellaneous'))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    // The wider list stays: narrowing it would fail on any commercial row.
  }
}
