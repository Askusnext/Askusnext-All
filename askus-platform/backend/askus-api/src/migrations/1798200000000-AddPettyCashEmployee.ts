import { MigrationInterface, QueryRunner } from 'typeorm';

/** Which staff member spent or received each petty cash entry. */
export class AddPettyCashEmployee1798200000000 implements MigrationInterface {
  name = 'AddPettyCashEmployee1798200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."petty_cash_entries" ADD COLUMN IF NOT EXISTS "employee_id" uuid`);
    await q.query(`ALTER TABLE "solutions"."petty_cash_entries" ADD COLUMN IF NOT EXISTS "employee_name" character varying(120)`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "solutions"."petty_cash_entries" DROP COLUMN IF EXISTS "employee_name"`);
    await q.query(`ALTER TABLE "solutions"."petty_cash_entries" DROP COLUMN IF EXISTS "employee_id"`);
  }
}
