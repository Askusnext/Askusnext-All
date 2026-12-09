import { MigrationInterface, QueryRunner } from 'typeorm';

/** A work item can be saved as a draft before it is really created: the raw form is kept as-is and the
 *  draft is removed automatically 48 hours after it was first saved (see TicketsService's sweep). */
export class AddTicketDrafts1797900000000 implements MigrationInterface {
  name = 'AddTicketDrafts1797900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets"
      ADD COLUMN IF NOT EXISTS "is_draft" boolean NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS "draft_expires_at" TIMESTAMP WITH TIME ZONE,
      ADD COLUMN IF NOT EXISTS "draft_form_data" jsonb`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_tickets_draft_expiry" ON "solutions"."tickets" ("is_draft", "draft_expires_at")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "solutions"."IDX_tickets_draft_expiry"`);
    await q.query(`ALTER TABLE "solutions"."tickets"
      DROP COLUMN IF EXISTS "draft_form_data", DROP COLUMN IF EXISTS "draft_expires_at", DROP COLUMN IF EXISTS "is_draft"`);
  }
}
