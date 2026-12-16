import { MigrationInterface, QueryRunner } from 'typeorm';

/** The cashback shared with the customer / business partner, stated when a ticket or lead is closed. */
export class AddCashback1798700000000 implements MigrationInterface {
  name = 'AddCashback1798700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets" ADD COLUMN IF NOT EXISTS "cashback" jsonb`);
    await q.query(`ALTER TABLE "solutions"."leads" ADD COLUMN IF NOT EXISTS "cashback" jsonb`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."tickets" DROP COLUMN IF EXISTS "cashback"`);
    await q.query(`ALTER TABLE "solutions"."leads" DROP COLUMN IF EXISTS "cashback"`);
  }
}
