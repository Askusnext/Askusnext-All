import { MigrationInterface, QueryRunner } from 'typeorm';

/** One ticket per recurring task and month: the key the monthly job stamps on a General ticket must be unique. */
export class AddRecurringTicketKey1799000000000 implements MigrationInterface {
  name = 'AddRecurringTicketKey1799000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_tickets_recurring_key" ON "solutions"."tickets" ((general_ticket_data ->> 'recurringKey')) WHERE general_ticket_data ->> 'recurringKey' IS NOT NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "solutions"."UQ_tickets_recurring_key"`);
  }
}
