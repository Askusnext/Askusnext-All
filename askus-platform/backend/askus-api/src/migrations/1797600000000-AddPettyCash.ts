import { MigrationInterface, QueryRunner } from 'typeorm';

/** Office petty cash ledger: cash received or spent, with an optional receipt. */
export class AddPettyCash1797600000000 implements MigrationInterface {
  name = 'AddPettyCash1797600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE "solutions"."petty_cash_entries" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "entry_date" date NOT NULL,
        "type" character varying(3) NOT NULL,
        "amount" numeric(12,2) NOT NULL,
        "category" character varying(60) NOT NULL,
        "party" character varying(120),
        "remarks" text,
        "receipt_file_name" character varying(200),
        "receipt_mime_type" character varying(100),
        "receipt_key" character varying(300),
        "created_by_id" uuid NOT NULL,
        "created_by_name" character varying(120) NOT NULL,
        "updated_by_id" uuid,
        "updated_by_name" character varying(120),
        "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
        CONSTRAINT "PK_petty_cash_entries" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_petty_cash_type" CHECK ("type" IN ('IN', 'OUT')),
        CONSTRAINT "CHK_petty_cash_amount" CHECK ("amount" > 0)
      )
    `);
    await q.query(`CREATE INDEX "IDX_petty_cash_entries_entry_date" ON "solutions"."petty_cash_entries" ("entry_date")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "solutions"."petty_cash_entries"`);
  }
}
