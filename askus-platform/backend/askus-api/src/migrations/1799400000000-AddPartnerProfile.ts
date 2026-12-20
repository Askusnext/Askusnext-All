import { MigrationInterface, QueryRunner } from 'typeorm';

/** An Askus Partner is a freelancer or an experienced partner (with years of experience): that decides the monthly target and pay. */
export class AddPartnerProfile1799400000000 implements MigrationInterface {
  name = 'AddPartnerProfile1799400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "identity"."users" ADD COLUMN IF NOT EXISTS "partner_category" varchar(12), ADD COLUMN IF NOT EXISTS "experience_years" smallint`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "identity"."users" DROP COLUMN IF EXISTS "partner_category", DROP COLUMN IF EXISTS "experience_years"`);
  }
}
