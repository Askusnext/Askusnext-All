import { MigrationInterface, QueryRunner } from 'typeorm';

/** Quote details of a New Insurance work item. Current insurance keeps using the policy column. */
export class AddTicketNewInsuranceData1796300000000 implements MigrationInterface {
  name = 'AddTicketNewInsuranceData1796300000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets" ADD COLUMN IF NOT EXISTS "new_insurance_ticket_data" jsonb`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets" DROP COLUMN IF EXISTS "new_insurance_ticket_data"`);
  }
}
