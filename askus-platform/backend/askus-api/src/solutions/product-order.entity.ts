import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

const money = { to: (v: number) => v, from: (v: string) => Number(v) };

/** An online purchase of one of Askus's own products. */
@Entity({ schema: 'solutions', name: 'product_orders' })
@Index(['createdAt'])
export class ProductOrder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 25, unique: true })
  txnId: string;

  @Column({ type: 'varchar', length: 40 })
  planId: string;

  @Column({ type: 'varchar', length: 120 })
  planName: string;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: money })
  baseAmount: number;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: money })
  gstAmount: number;

  @Column({ type: 'numeric', precision: 12, scale: 2, transformer: money })
  amount: number;

  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Column({ type: 'varchar', length: 10 })
  mobile: string;

  @Column({ type: 'varchar', length: 120 })
  email: string;

  @Column({ type: 'varchar', length: 10, default: 'Pending' })
  status: 'Pending' | 'Paid' | 'Refunded';

  @Column({ type: 'timestamptz', nullable: true })
  paidAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  refundedAt: Date | null;

  /** The refund reference and reason, and who recorded it. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  refundNote: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
