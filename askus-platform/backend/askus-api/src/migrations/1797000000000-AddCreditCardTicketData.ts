import { MigrationInterface, QueryRunner } from 'typeorm';

/** Details of the credit card work items (bill payment and swipe). Existing data is untouched. */
export class AddCreditCardTicketData1797000000000 implements MigrationInterface {
  name = 'AddCreditCardTicketData1797000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets" ADD COLUMN IF NOT EXISTS "credit_card_ticket_data" jsonb`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets" DROP COLUMN IF EXISTS "credit_card_ticket_data"`);
  }
}
