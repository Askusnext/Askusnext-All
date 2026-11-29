import { MigrationInterface, QueryRunner } from 'typeorm';

/** Normalised table for Loans work items (1:1 with a ticket). Existing data is untouched. */
export class AddLoanDetails1796700000000 implements MigrationInterface {
  name = 'AddLoanDetails1796700000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE IF NOT EXISTS "solutions"."loan_details" (
      "ticket_id" uuid NOT NULL,
      "loan_type" character varying(25) NOT NULL,
      "amount" numeric(14,2) NOT NULL,
      "tenure_months" smallint NOT NULL,
      "purpose" character varying(300),
      "existing_emi" numeric(12,2),
      "lender" character varying(80),
      "date_of_birth" date NOT NULL,
      "gender" character varying(10),
      "pan_number" character varying(10) NOT NULL,
      "email" character varying(120),
      "address" character varying(300) NOT NULL,
      "city" character varying(60) NOT NULL,
      "state" character varying(60) NOT NULL,
      "pincode" character varying(6) NOT NULL,
      "employment_type" character varying(20) NOT NULL,
      "employer_name" character varying(120),
      "designation" character varying(80),
      "work_experience_years" numeric(4,1),
      "monthly_income" numeric(12,2) NOT NULL,
      "salary_payment_mode" character varying(20),
      "salary_bank" character varying(80),
      "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_loan_details" PRIMARY KEY ("ticket_id"),
      CONSTRAINT "FK_loan_details_ticket" FOREIGN KEY ("ticket_id") REFERENCES "solutions"."tickets"("id") ON DELETE CASCADE,
      CONSTRAINT "CHK_loan_details_type" CHECK ("loan_type" IN ('Personal', 'Home', 'Business', 'Vehicle', 'Education', 'Loan Against Property', 'Consumer Durable', 'Other')),
      CONSTRAINT "CHK_loan_details_amount" CHECK ("amount" > 0),
      CONSTRAINT "CHK_loan_details_tenure" CHECK ("tenure_months" BETWEEN 1 AND 480),
      CONSTRAINT "CHK_loan_details_emi" CHECK ("existing_emi" >= 0),
      CONSTRAINT "CHK_loan_details_gender" CHECK ("gender" IN ('Male', 'Female', 'Other')),
      CONSTRAINT "CHK_loan_details_pan" CHECK ("pan_number" ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'),
      CONSTRAINT "CHK_loan_details_pincode" CHECK ("pincode" ~ '^[0-9]{6}$'),
      CONSTRAINT "CHK_loan_details_employment" CHECK ("employment_type" IN ('salaried_bank', 'salaried_cash', 'self_employed', 'government', 'psu', 'contract', 'daily_wage')),
      CONSTRAINT "CHK_loan_details_experience" CHECK ("work_experience_years" BETWEEN 0 AND 60),
      CONSTRAINT "CHK_loan_details_income" CHECK ("monthly_income" >= 0),
      CONSTRAINT "CHK_loan_details_salary_mode" CHECK ("salary_payment_mode" IN ('bank_transfer', 'cash', 'cheque'))
    )`);
    await q.query(`CREATE INDEX IF NOT EXISTS "IDX_loan_details_pan" ON "solutions"."loan_details" ("pan_number")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE IF EXISTS "solutions"."loan_details"`);
  }
}
