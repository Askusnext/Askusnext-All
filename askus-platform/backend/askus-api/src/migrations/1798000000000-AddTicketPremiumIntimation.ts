import { MigrationInterface, QueryRunner } from 'typeorm';

/** The editable rows behind an Insurance work item's generated Premium Intimation PDF. */
export class AddTicketPremiumIntimation1798000000000 implements MigrationInterface {
  name = 'AddTicketPremiumIntimation1798000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets" ADD COLUMN IF NOT EXISTS "premium_intimation" jsonb`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets" DROP COLUMN IF EXISTS "premium_intimation"`);
  }
}
