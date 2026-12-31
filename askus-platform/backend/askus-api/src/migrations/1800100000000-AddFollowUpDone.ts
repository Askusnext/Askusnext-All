import { MigrationInterface, QueryRunner } from 'typeorm';

/** The renewal follow-ups each person has ticked off for the day, on the Pending Work page. */
export class AddFollowUpDone1800100000000 implements MigrationInterface {
  name = 'AddFollowUpDone1800100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "solutions"."follow_up_done" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(), "user_id" uuid NOT NULL, "ref_id" uuid NOT NULL, "day" character varying(10) NOT NULL,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), CONSTRAINT "PK_follow_up_done" PRIMARY KEY ("id"))`);
    await q.query(`CREATE UNIQUE INDEX IF NOT EXISTS "UQ_follow_up_done_user_ref_day" ON "solutions"."follow_up_done" ("user_id", "ref_id", "day")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "solutions"."follow_up_done"`);
  }
}
