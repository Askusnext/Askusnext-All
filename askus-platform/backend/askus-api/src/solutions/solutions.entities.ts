import { Column, CreateDateColumn, DeleteDateColumn, Entity, Index, PrimaryColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import type { Cashback } from './cashback';

export type PolicyType = 'Comprehensive' | 'ThirdParty' | 'OwnDamage' | 'ZeroDep';
export type InsuranceStatus = 'Active' | 'ExpiringSoon' | 'Expired' | 'Cancelled' | 'NewPolicy';
export type PaymentStatus = 'Pending' | 'Paid' | 'Partial' | 'Refunded';
/** Shared lifecycle: Open → InProgress → AwaitingResponse → Resolved → Closed, plus Reopened if closed in error. Lost: the customer did not go ahead. */
export type TicketStatus = 'Open' | 'InProgress' | 'AwaitingResponse' | 'Resolved' | 'Closed' | 'Reopened' | 'Lost';
export const TICKET_STATUSES: TicketStatus[] = ['Open', 'InProgress', 'AwaitingResponse', 'Resolved', 'Closed', 'Reopened', 'Lost'];
export type Priority = 'Critical' | 'High' | 'Medium' | 'Low';
export type TicketType = 'Insurance' | 'O2Taxi' | 'General' | 'DailyActivity' | 'Support' | 'Payment' | 'Office' | 'Other' | 'Loans' | 'NewInsurance' | 'CCBillPayment' | 'CCSwipe';
export type KBCategory = 'O2Taxi' | 'AlphaaInsurance' | 'AlphaaLoans' | 'General';
export type AttendanceStatus = 'Present' | 'Absent' | 'Half Day' | 'Holiday' | 'Leave';
export type FuelType = 'Petrol' | 'Diesel' | 'Electric' | 'CNG' | 'Hybrid';

import type { NewPolicy } from './new-policy';

export interface IInsurancePolicy {
  insurer: string;
  policyNumber?: string;
  policyType: PolicyType;
  idv?: number;
  netPremium: number;
  gst: number;
  totalPremium: number;
  ncbPercent: number;
  startDate: string;
  expiryDate: string;
  /** Set once the work is finished: the dates of the policy that was renewed. */
  previousExpiryDate?: string;
  previousStartDate?: string;
  /** The previous policy's details are placeholders, not the customer's real ones. */
  dummyValues?: boolean;
  renewalDate?: string;
  insuranceStatus: InsuranceStatus;
}

/** One amount received from the customer. A wrong one is cancelled, never removed. */
export interface PaymentReceipt {
  id: string;
  amount: number;
  /** The day the money came in; not known for a total entered before receipts were listed. */
  receivedOn?: string;
  mode?: string;
  byName: string;
  at?: string;
  /** Set for money that came through the payment gateway. */
  transactionId?: string;
  cancelled?: { byName: string; at: string; reason: string };
}

export interface ITicketPayment {
  /** The payment link shared with the customer. */
  linkUrl?: string;
  linkAmount?: number;
  linkCreatedAt?: string;
  amount: number;
  paymentStatus: PaymentStatus;
  collected?: boolean;
  /** Received from the customer so far (all instalments added up). */
  collectedAmount?: number;
  /** What `collectedAmount` is made of. */
  receipts?: PaymentReceipt[];
  /** Cashback on non-insurance work; insurance keeps it in the New Policy Details. */
  cashbackAmount?: number;
  paymentMode?: string;
  transactionId?: string;
  paidAt?: string;
  /** The insurer the customer chose and paid for, and the row of the saved quotation it came from. Set by the online payment. */
  insurer?: string;
  quoteRow?: number;
}

export interface ITicketDocument {
  id: string;
  type: 'RC' | 'Insurance' | 'Aadhaar' | 'PAN' | 'VehiclePhoto' | 'SalarySlip' | 'BankStatement' | 'ITR' | 'IncomeProof' | 'CardImage' | 'PremiumIntimation' | 'PremiumIntimationCustomer' | 'QuotationComparison' | 'QuotationCustomer' | 'PolicyCopy' | 'PaymentProof' | 'CashbackProof' | 'CommissionProof' | 'Other';
  fileName: string;
  /** Empty for files in private storage, which are opened through a signed link. */
  fileUrl: string;
  storageKey?: string;
  fileSizeBytes: number;
  uploadedAt: string;
}

export interface IActivityLog {
  id: string;
  action: string;
  note?: string;
  performedByName: string;
  createdAt: string;
  /** About money: entered, changed, removed or sent. */
  amount?: boolean;
}

export interface IDayEntry {
  date: string;
  status: AttendanceStatus;
  hours: number;
}

const SCHEMA = 'solutions';

@Entity({ schema: SCHEMA, name: 'customers' })
export class SolutionsCustomer {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // Link to the shared identity user once the customer signs in to the portal.
  @Index({ unique: true })
  @Column({ type: 'uuid', nullable: true })
  userId: string | null;

  @Column()
  name: string;

  @Index()
  @Column()
  mobile: string;

  @Index({ unique: true })
  @Column({ type: 'varchar', nullable: true })
  email: string | null;

  @Column({ type: 'varchar', nullable: true })
  address: string | null;

  @Column({ type: 'varchar', nullable: true })
  city: string | null;

  @Column({ type: 'varchar', nullable: true })
  pincode: string | null;

  @Column({ default: true })
  isActive: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity({ schema: SCHEMA, name: 'vehicles' })
export class SolutionsVehicle {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column()
  registrationNo: string;

  @Column()
  make: string;

  @Column()
  vehicleModel: string;

  @Column()
  year: number;

  @Column({ type: 'varchar', default: 'Petrol' })
  fuelType: FuelType;

  @Column({ type: 'int', nullable: true })
  engineCC: number | null;

  @Column({ type: 'varchar', nullable: true })
  chassisNo: string | null;

  @Column({ type: 'varchar', nullable: true })
  engineNo: string | null;

  @Column({ type: 'varchar', nullable: true })
  colour: string | null;

  @Column({ type: 'uuid' })
  customerId: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity({ schema: SCHEMA, name: 'counters' })
export class Counter {
  @PrimaryColumn()
  id: string;

  @Column({ default: 0 })
  seq: number;
}

@Entity({ schema: SCHEMA, name: 'tickets' })
export class Ticket {
  /** Stated when the work item is closed. */
  @Column({ type: 'jsonb', nullable: true })
  cashback: Cashback | null;

  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column()
  ticketNumber: string;

  @Column()
  title: string;

  @Index()
  @Column({ type: 'varchar', default: 'Open' })
  status: TicketStatus;

  @Column({ type: 'varchar', default: 'Medium' })
  priority: Priority;

  @Column({ type: 'varchar', default: 'Insurance' })
  ticketType: TicketType;

  @Column({ type: 'varchar', nullable: true })
  assignedToId: string | null;

  @Column({ type: 'varchar', nullable: true })
  assignedToName: string | null;

  /** The Askus Partner who referred this customer (a registered partner account), and their name as it was when chosen. */
  @Column({ type: 'uuid', nullable: true })
  referredById: string | null;

  @Column({ type: 'varchar', nullable: true })
  referredByName: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  dueDate: Date | null;

  @Column({ type: 'text', nullable: true })
  internalNotes: string | null;

  @Index()
  @Column({ type: 'uuid', nullable: true })
  customerId: string | null;

  @Column()
  customerName: string;

  @Column()
  customerMobile: string;

  @Column({ type: 'uuid', nullable: true })
  vehicleId: string | null;

  @Index()
  @Column({ type: 'varchar', nullable: true })
  vehicleRegNo: string | null;

  @Column({ type: 'varchar', nullable: true })
  vehicleName: string | null;

  @Column({ type: 'jsonb', nullable: true })
  policy: IInsurancePolicy | null;

  /** The policy the insurer issued (insurance items): all of it must be filled in before the item can be closed. */
  @Column({ type: 'jsonb', nullable: true })
  newPolicy: NewPolicy | null;

  @Column({ type: 'jsonb', default: () => `'{"amount": 0, "paymentStatus": "Pending"}'` })
  payment: ITicketPayment;

  @Column({ default: false })
  raisedByCustomer: boolean;

  /** The staff member who created it (null for customer-raised and pre-existing tickets). Drives "own tickets" access. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  /** Set on tickets the Renewals job opens: which closed ticket's policy this renews, and which expiry it is for. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  renewalOfId: string | null;

  @Column({ type: 'varchar', nullable: true })
  renewalFor: string | null;

  /** On an endorsement, claim or other support item: the insurance work item it is about. */
  @Index('IDX_tickets_linked_ticket')
  @Column({ type: 'uuid', nullable: true })
  linkedTicketId: string | null;

  @Column({ type: 'jsonb', nullable: true })
  paymentTicketData: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  officeTicketData: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  otherTicketData: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  o2TaxiTicketData: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  dailyActivityTicketData: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  supportTicketData: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  generalTicketData: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  loanTicketData: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  creditCardTicketData: Record<string, unknown> | null;

  @Column({ type: 'jsonb', nullable: true })
  newInsuranceTicketData: Record<string, unknown> | null;

  @Column({ type: 'jsonb', default: () => `'[]'` })
  documents: ITicketDocument[];

  @Column({ type: 'jsonb', default: () => `'[]'` })
  activityLog: IActivityLog[];

  /** True while this is a saved-but-not-yet-created draft. It is removed automatically 48h after it was saved. */
  @Index()
  @Column({ default: false })
  isDraft: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  draftExpiresAt: Date | null;

  /** The raw, unvalidated form values of a draft, exactly as the client last saved them. */
  @Column({ type: 'jsonb', nullable: true })
  draftFormData: Record<string, unknown> | null;

  /** The editable rows behind the generated Premium Intimation PDF (the latest copy lives in `documents`). */
  @Column({ type: 'jsonb', nullable: true })
  premiumIntimation: Record<string, unknown> | null;

  /** The insurer-by-insurer quotes offered for this vehicle (the customer's PDF copy lives in `documents`). */
  @Column({ type: 'jsonb', nullable: true })
  quotationComparison: Record<string, unknown> | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  /** Tickets are never hard-deleted, so their history is never lost. */
  @DeleteDateColumn({ type: 'timestamptz' })
  deletedAt: Date | null;
}

@Entity({ schema: SCHEMA, name: 'timesheets' })
@Index(['userId', 'weekStart'], { unique: true })
export class Timesheet {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column()
  employeeName: string;

  @Column()
  employeeId: string;

  @Column()
  role: string;

  @Column()
  weekStart: string;

  @Column({ type: 'jsonb', default: () => `'[]'` })
  entries: IDayEntry[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

@Entity({ schema: SCHEMA, name: 'kb_articles' })
export class KBArticle {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  title: string;

  @Index({ unique: true })
  @Column()
  slug: string;

  @Column({ type: 'varchar', default: 'General' })
  category: KBCategory;

  @Column({ type: 'text' })
  body: string;

  @Column({ default: true })
  published: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
