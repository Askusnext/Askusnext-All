import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** Mirrored in the web app (src/api/companyContacts.ts). */
export const COMPANY_TYPES = ['Insurance company', 'Bank / NBFC', 'Partner portal (POSP)', 'Vehicle dealer', 'Garage / Surveyor', 'RTO / Government', 'Supplier / Vendor', 'Other'];
export const CONTACT_PURPOSES = ['Quotation', 'Policy issue', 'Renewal', 'Endorsement / Correction', 'Inspection', 'Claims', 'Payment / Commission', 'Loan processing', 'Portal / Technical support', 'Escalation', 'Other'];

/** A person at another company we work with: whom to call at an insurer or a bank, and for what. */
@Entity({ schema: 'solutions', name: 'company_contacts' })
@Index(['company'])
export class CompanyContact {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 80 })
  name: string;

  /** Their job there: "Manager", "Claims officer". */
  @Column({ type: 'varchar', length: 80 })
  role: string;

  @Column({ type: 'varchar', length: 100 })
  company: string;

  @Column({ type: 'varchar', length: 40 })
  companyType: string;

  /** What to contact them for. */
  @Column({ type: 'jsonb' })
  purposes: string[];

  /** Digits only, with a leading + for a foreign number. */
  @Column({ type: 'varchar', length: 16 })
  phone: string;

  @Column({ type: 'varchar', length: 16, nullable: true })
  altPhone: string | null;

  @Column({ type: 'varchar', length: 120 })
  email: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  branch: string | null;

  /** Our own code with that company, which they ask for on every call. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  ourCode: string | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  notes: string | null;

  /** False once they have left or moved: kept for the record, out of the everyday list. */
  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'uuid' })
  createdById: string;

  @Column({ type: 'varchar', length: 120 })
  createdByName: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  updatedByName: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
