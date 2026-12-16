import { MigrationInterface, QueryRunner } from 'typeorm';

/** Which renewal reminder was last sent for a calendar entry, so each one goes out once. */
export class AddRenewalReminderStep1798800000000 implements MigrationInterface {
  name = 'AddRenewalReminderStep1798800000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."meetings" ADD COLUMN IF NOT EXISTS "last_reminder" character varying(20)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."meetings" DROP COLUMN IF EXISTS "last_reminder"`);
  }
}
