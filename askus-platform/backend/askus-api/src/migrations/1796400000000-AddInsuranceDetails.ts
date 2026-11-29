import { MigrationInterface, QueryRunner } from 'typeorm';

/** Normalised tables for insurance work items: details (1:1 with a ticket) and the nominee. Existing data is untouched. */
export class AddInsuranceDetails1796400000000 implements MigrationInterface {
  name = 'AddInsuranceDetails1796400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "solutions"."insurance_details" (
      "ticket_id" uuid NOT NULL,
      "vehicle_year" smallint,
      "fuel_type" character varying(10),
      "vehicle_colour" character varying(30),
      "chassis_number" character varying(30),
      "engine_number" character varying(30),
      "owner_address" character varying(300),
      "new_cover_type" character varying(20) NOT NULL,
      "new_idv" numeric(12,2),
      "preferred_insurers" text array NOT NULL DEFAULT '{}',
      "add_ons" text array NOT NULL DEFAULT '{}',
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_insurance_details" PRIMARY KEY ("ticket_id"),
      CONSTRAINT "FK_insurance_details_ticket" FOREIGN KEY ("ticket_id") REFERENCES "solutions"."tickets"("id") ON DELETE CASCADE,
      CONSTRAINT "CHK_insurance_details_year" CHECK ("vehicle_year" BETWEEN 1950 AND 2100),
      CONSTRAINT "CHK_insurance_details_fuel" CHECK ("fuel_type" IN ('Petrol', 'Diesel', 'Electric', 'CNG', 'Hybrid', 'LPG')),
      CONSTRAINT "CHK_insurance_details_cover" CHECK ("new_cover_type" IN ('Comprehensive', 'Third Party')),
      CONSTRAINT "CHK_insurance_details_idv" CHECK ("new_idv" >= 10000),
      CONSTRAINT "CHK_insurance_details_comprehensive_idv" CHECK ("new_cover_type" <> 'Comprehensive' OR "new_idv" IS NOT NULL)
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_insurance_details_chassis" ON "solutions"."insurance_details" ("chassis_number")`);
    await q.query(`CREATE TABLE IF NOT EXISTS "solutions"."insurance_nominees" (
      "ticket_id" uuid NOT NULL,
      "full_name" character varying(80) NOT NULL,
      "relationship" character varying(20) NOT NULL,
      "age" smallint NOT NULL,
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_insurance_nominees" PRIMARY KEY ("ticket_id"),
      CONSTRAINT "FK_insurance_nominees_details" FOREIGN KEY ("ticket_id") REFERENCES "solutions"."insurance_details"("ticket_id") ON DELETE CASCADE,
      CONSTRAINT "CHK_insurance_nominees_relationship" CHECK ("relationship" IN ('Spouse', 'Son', 'Daughter', 'Father', 'Mother', 'Brother', 'Sister', 'Other')),
      CONSTRAINT "CHK_insurance_nominees_age" CHECK ("age" BETWEEN 1 AND 120)
    )`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "solutions"."insurance_nominees"`);
    await q.query(`DROP TABLE IF EXISTS "solutions"."insurance_details"`);
  }
}
