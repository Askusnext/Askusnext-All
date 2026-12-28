import { MigrationInterface, QueryRunner } from 'typeorm';

/** The people we deal with at insurers, banks and other companies. */
export class AddCompanyContacts1800000000000 implements MigrationInterface {
  name = 'AddCompanyContacts1800000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "solutions"."company_contacts" (
      "id" uuid NOT NULL DEFAULT gen_random_uuid(), "name" character varying(80) NOT NULL, "role" character varying(80) NOT NULL, "company" character varying(100) NOT NULL,
      "company_type" character varying(40) NOT NULL, "purposes" jsonb NOT NULL, "phone" character varying(16) NOT NULL, "alt_phone" character varying(16),
      "email" character varying(120) NOT NULL, "branch" character varying(100), "our_code" character varying(40), "notes" character varying(1000),
      "is_active" boolean NOT NULL DEFAULT true, "created_by_id" uuid NOT NULL, "created_by_name" character varying(120) NOT NULL, "updated_by_name" character varying(120),
      "created_at" TIMESTAMPTZ NOT NULL DEFAULT now(), "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(),
      CONSTRAINT "PK_company_contacts" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_company_contacts_company" ON "solutions"."company_contacts" ("company")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "solutions"."company_contacts"`);
  }
}
