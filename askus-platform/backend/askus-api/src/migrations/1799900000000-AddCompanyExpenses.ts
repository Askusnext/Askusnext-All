import { MigrationInterface, QueryRunner } from 'typeorm';

/** What the company spends to run, and income no work item records, for the Super Admin's Company Performance page. */
export class AddCompanyExpenses1799900000000 implements MigrationInterface {
  name = 'AddCompanyExpenses1799900000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "solutions"."company_expenses" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(), "kind" character varying(3) NOT NULL, "entry_date" date NOT NULL, "category" character varying(40) NOT NULL,
      "amount" numeric(12,2) NOT NULL, "party" character varying(120), "notes" character varying(300),
      "created_by_id" uuid NOT NULL, "created_by_name" character varying(120) NOT NULL, "updated_by_name" character varying(120),
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(), "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT "PK_company_expenses" PRIMARY KEY ("id"),
      CONSTRAINT "CHK_company_expenses_kind" CHECK ("kind" IN ('IN', 'OUT')), CONSTRAINT "CHK_company_expenses_amount" CHECK ("amount" > 0))`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_company_expenses_entry_date" ON "solutions"."company_expenses" ("entry_date")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "solutions"."company_expenses"`);
  }
}
