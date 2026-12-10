import { MigrationInterface, QueryRunner } from 'typeorm';

/** The insurer-by-insurer quotes offered on an Insurance work item. */
export class AddTicketQuotationComparison1798100000000 implements MigrationInterface {
  name = 'AddTicketQuotationComparison1798100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets" ADD COLUMN IF NOT EXISTS "quotation_comparison" jsonb`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets" DROP COLUMN IF EXISTS "quotation_comparison"`);
  }
}
