import { MigrationInterface, QueryRunner } from 'typeorm';

/** Groups the occurrences a "repeat daily/weekdays" add created, so the series can be told apart and bulk-deleted. */
export class AddMeetingRecurrence1797200000000 implements MigrationInterface {
  name = 'AddMeetingRecurrence1797200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."meetings" ADD COLUMN IF NOT EXISTS "recurrence_id" uuid`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_meetings_recurrence_id" ON "solutions"."meetings" ("recurrence_id")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX IF EXISTS "solutions"."IDX_meetings_recurrence_id"`);
    await q.query(`ALTER TABLE "solutions"."meetings" DROP COLUMN IF EXISTS "recurrence_id"`);
  }
}
