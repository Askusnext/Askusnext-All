import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, OneToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { Ticket } from './solutions.entities';

export const LOAN_TYPES = ['Personal', 'Home', 'Business', 'Vehicle', 'Education', 'Loan Against Property', 'Consumer Durable', 'Other'] as const;
export const EMPLOYMENT_TYPES = ['salaried_bank', 'salaried_cash', 'self_employed', 'government', 'psu', 'contract', 'daily_wage'] as const;
export const GENDERS = ['Male', 'Female', 'Other'] as const;
export const SALARY_MODES = ['bank_transfer', 'cash', 'cheque'] as const;

/** numeric columns come back from PostgreSQL as text. */
const money = { to: (v?: number | null) => v, from: (v: string | null) => (v === null ? null : Number(v)) };

/**
 * What a Loans work item records about the applicant, their work and the loan wanted. One row per work item; the
 * customer's name and mobile stay on the ticket, so nothing is stored twice.
 */
@Entity({ schema: 'solutions', name: 'loan_details' })
@Check('CHK_loan_details_type', "\"loan_type\" IN ('Personal', 'Home', 'Business', 'Vehicle', 'Education', 'Loan Against Property', 'Consumer Durable', 'Other')")
@Check('CHK_loan_details_amount', "\"amount\" > 0")
@Check('CHK_loan_details_tenure', "\"tenure_months\" BETWEEN 1 AND 480")
@Check('CHK_loan_details_emi', "\"existing_emi\" >= 0")
@Check('CHK_loan_details_gender', "\"gender\" IN ('Male', 'Female', 'Other')")
@Check('CHK_loan_details_pan', "\"pan_number\" ~ '^[A-Z]{5}[0-9]{4}[A-Z]$'")
@Check('CHK_loan_details_pincode', "\"pincode\" ~ '^[0-9]{6}$'")
@Check('CHK_loan_details_employment', "\"employment_type\" IN ('salaried_bank', 'salaried_cash', 'self_employed', 'government', 'psu', 'contract', 'daily_wage')")
@Check('CHK_loan_details_experience', "\"work_experience_years\" BETWEEN 0 AND 60")
@Check('CHK_loan_details_income', "\"monthly_income\" >= 0")
@Check('CHK_loan_details_salary_mode', "\"salary_payment_mode\" IN ('bank_transfer', 'cash', 'cheque')")
export class LoanDetails {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_loan_details' })
  ticketId: string;

  @OneToOne(() => Ticket, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'ticket_id', foreignKeyConstraintName: 'FK_loan_details_ticket' })
  ticket?: Ticket;

  @Column({ type: 'varchar', length: 25 })
  loanType: string;

  @Column({ type: 'numeric', precision: 14, scale: 2, transformer: money })
  amount: number;

  @Column({ type: 'smallint' })
  tenureMonths: number;

  @Column({ type: 'varchar', length: 300, nullable: true })
  purpose: string | null;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: money, nullable: true })
  existingEmi: number | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  lender: string | null;

  @Column({ type: 'date' })
  dateOfBirth: string;

  @Column({ type: 'varchar', length: 10, nullable: true })
  gender: string | null;

  @Index('IDX_loan_details_pan')
  @Column({ type: 'varchar', length: 10 })
  panNumber: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  email: string | null;

  @Column({ type: 'varchar', length: 300 })
  address: string;

  @Column({ type: 'varchar', length: 60 })
  city: string;

  @Column({ type: 'varchar', length: 60 })
  state: string;

  @Column({ type: 'varchar', length: 6 })
  pincode: string;

  @Column({ type: 'varchar', length: 20 })
  employmentType: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  employerName: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  designation: string | null;

  @Column({ type: 'numeric', precision: 4, scale: 1, transformer: money, nullable: true })
  workExperienceYears: number | null;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: money })
  monthlyIncome: number;

  @Column({ type: 'varchar', length: 20, nullable: true })
  salaryPaymentMode: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  salaryBank: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
