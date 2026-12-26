import { Check, Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

const money = { to: (v: number) => v, from: (v: string) => Number(v) };

export const EXPENSE_CATEGORIES = ['Office rent', 'Employee salary', 'Advertisement', 'Equipment', 'Electricity and internet', 'Software', 'Travel', 'Office supplies', 'Tax and fees', 'Other expense'] as const;
export const INCOME_CATEGORIES = ['Loan commission', 'Incentive', 'Other income'] as const;

/**
 * What the company spends to run (rent, salaries, advertising...), and income that no work item records. Super Admin only,
 * salaries included, so changes are kept on the entry itself and never written to the activity log that Admins read.
 */
@Entity({ schema: 'solutions', name: 'company_expenses' })
@Check('CHK_company_expenses_kind', `"kind" IN ('IN', 'OUT')`)
@Check('CHK_company_expenses_amount', `"amount" > 0`)
@Index(['entryDate'])
export class CompanyExpense {
  @PrimaryGeneratedColumn('uuid') id: string;
  @Column({ type: 'varchar', length: 3 }) kind: 'IN' | 'OUT';
  @Column({ type: 'date' }) entryDate: string;
  @Column({ type: 'varchar', length: 40 }) category: string;
  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: money }) amount: number;
  /** Who was paid, or who paid Askus. */
  @Column({ type: 'varchar', length: 120, nullable: true }) party: string | null;
  @Column({ type: 'varchar', length: 300, nullable: true }) notes: string | null;
  @Column({ type: 'uuid' }) createdById: string;
  @Column({ type: 'varchar', length: 120 }) createdByName: string;
  @Column({ type: 'varchar', length: 120, nullable: true }) updatedByName: string | null;
  @CreateDateColumn({ type: 'timestamptz' }) createdAt: Date;
  @UpdateDateColumn({ type: 'timestamptz' }) updatedAt: Date;
}
