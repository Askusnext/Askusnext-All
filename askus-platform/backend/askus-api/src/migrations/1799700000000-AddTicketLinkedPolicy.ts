import { MigrationInterface, QueryRunner } from 'typeorm';

/** An endorsement, claim or other support work item points at the insurance work item it is about. */
export class AddTicketLinkedPolicy1799700000000 implements MigrationInterface {
  name = 'AddTicketLinkedPolicy1799700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets" ADD COLUMN IF NOT EXISTS "linked_ticket_id" uuid`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_tickets_linked_ticket" ON "solutions"."tickets" ("linked_ticket_id")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "solutions"."IDX_tickets_linked_ticket"`);
    await q.query(`ALTER TABLE "solutions"."tickets" DROP COLUMN IF EXISTS "linked_ticket_id"`);
  }
}
