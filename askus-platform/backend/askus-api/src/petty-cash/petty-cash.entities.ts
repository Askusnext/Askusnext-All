import { Check, Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

const SCHEMA = 'solutions';

export const PETTY_CASH_TYPES = ['IN', 'OUT'] as const;
export type PettyCashType = (typeof PETTY_CASH_TYPES)[number];

/** numeric columns come back from PostgreSQL as text. */
const money = { to: (v: number) => v, from: (v: string) => Number(v) };

/**
 * One petty cash transaction: office cash received (top-up, reimbursement) or spent (stationery, tea, conveyance,
 * courier...). The running balance is never stored; it is summed in date order when entries are listed, so it can
 * never drift from the entries themselves.
 */
@Entity({ schema: SCHEMA, name: 'petty_cash_entries' })
@Check('CHK_petty_cash_type', `"type" IN ('IN', 'OUT')`)
@Check('CHK_petty_cash_amount', `"amount" > 0`)
@Index(['entryDate'])
export class PettyCashEntry {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'date' })
  entryDate: string;

  @Column({ type: 'varchar', length: 3 })
  type: PettyCashType;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: money })
  amount: number;

  @Column({ type: 'varchar', length: 60 })
  category: string;

  /** The staff member who spent or received the cash. Null only on entries made before this was recorded. */
  @Column({ type: 'uuid', nullable: true })
  employeeId: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  employeeName: string | null;

  /** Who was paid, or who the cash was received from. */
  @Column({ type: 'varchar', length: 120, nullable: true })
  party: string | null;

  @Column({ type: 'text', nullable: true })
  remarks: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  receiptFileName: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  receiptMimeType: string | null;

  /** Never returned by the API. */
  @Column({ type: 'varchar', length: 300, nullable: true, select: false })
  receiptKey: string | null;

  @Column({ type: 'uuid' })
  createdById: string;

  @Column({ type: 'varchar', length: 120 })
  createdByName: string;

  @Column({ type: 'uuid', nullable: true })
  updatedById: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  updatedByName: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
