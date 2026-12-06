import { MigrationInterface, QueryRunner } from 'typeorm';

/** Two more covers to choose from: Zero Depreciation and Bundled. Both are own-damage covers, so they need an IDV like Comprehensive. */
export class AddZeroDepAndBundledCovers1797800000000 implements MigrationInterface {
  name = 'AddZeroDepAndBundledCovers1797800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."insurance_details" DROP CONSTRAINT IF EXISTS "CHK_insurance_details_cover_v2"`);
    await q.query(`ALTER TABLE "solutions"."insurance_details" DROP CONSTRAINT IF EXISTS "CHK_insurance_details_cover_v3"`);
    await q.query(`ALTER TABLE "solutions"."insurance_details" ADD CONSTRAINT "CHK_insurance_details_cover_v3"
      CHECK ("new_cover_type" IN ('Comprehensive', 'Zero Depreciation', 'Bundled', 'Third Party', 'Standalone OD'))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    // The wider list stays: narrowing it would fail on any row that already uses the new covers.
  }
}
