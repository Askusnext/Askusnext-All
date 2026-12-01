import { MigrationInterface, QueryRunner } from 'typeorm';

/** A video-call link (Google Meet, Teams, Zoom, ...) on a manual meeting, so staff can join it from a "Join" button. */
export class AddMeetingLink1797100000000 implements MigrationInterface {
  name = 'AddMeetingLink1797100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."meetings" ADD COLUMN IF NOT EXISTS "meeting_link" character varying(500)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."meetings" DROP COLUMN IF EXISTS "meeting_link"`);
  }
}
