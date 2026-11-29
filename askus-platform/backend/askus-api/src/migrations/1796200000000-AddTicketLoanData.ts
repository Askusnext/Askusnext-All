import { MigrationInterface, QueryRunner } from 'typeorm';

/** Details of a Loans work item. The new 'Loans' type itself needs no change: ticket_type is a plain string. */
export class AddTicketLoanData1796200000000 implements MigrationInterface {
  name = 'AddTicketLoanData1796200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets" ADD COLUMN IF NOT EXISTS "loan_ticket_data" jsonb`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets" DROP COLUMN IF EXISTS "loan_ticket_data"`);
  }
}
