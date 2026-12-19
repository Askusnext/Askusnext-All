import { MigrationInterface, QueryRunner } from 'typeorm';

/** The policy an insurer issued, kept apart from the previous policy details. */
export class AddNewPolicyToTickets1799100000000 implements MigrationInterface {
  name = 'AddNewPolicyToTickets1799100000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets" ADD COLUMN IF NOT EXISTS "new_policy" jsonb`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets" DROP COLUMN IF EXISTS "new_policy"`);
  }
}
