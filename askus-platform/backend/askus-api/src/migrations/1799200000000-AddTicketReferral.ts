import { MigrationInterface, QueryRunner } from 'typeorm';

/** Which Askus Partner referred a work item. */
export class AddTicketReferral1799200000000 implements MigrationInterface {
  name = 'AddTicketReferral1799200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets" ADD COLUMN IF NOT EXISTS "referred_by_id" uuid, ADD COLUMN IF NOT EXISTS "referred_by_name" varchar`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets" DROP COLUMN IF EXISTS "referred_by_id", DROP COLUMN IF EXISTS "referred_by_name"`);
  }
}
