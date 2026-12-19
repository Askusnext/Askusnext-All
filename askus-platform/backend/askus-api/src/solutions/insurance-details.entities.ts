import { Check, Column, CreateDateColumn, Entity, Index, JoinColumn, OneToOne, PrimaryColumn, UpdateDateColumn } from 'typeorm';
import { Ticket } from './solutions.entities';

const SCHEMA = 'solutions';

export const VEHICLE_TYPES = ['Car', 'Bike', 'Auto', 'Commercial'] as const;
export const FUEL_TYPES = ['Petrol', 'Diesel', 'Electric', 'CNG', 'CNG + Petrol', 'Hybrid', 'LPG'] as const;
export const COVER_TYPES = ['Comprehensive', 'Zero Depreciation', 'Bundled', 'Third Party', 'Standalone OD'] as const;
export const VEHICLE_USAGES = ['Private', 'Taxi', 'Goods Carrying', 'Passenger Carrying', 'Miscellaneous'] as const;
export const OWNER_TYPES = ['Individual', 'Corporate'] as const;
export const NOMINEE_RELATIONSHIPS = ['Spouse', 'Son', 'Daughter', 'Father', 'Mother', 'Brother', 'Sister', 'Other'] as const;
const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(', ');

/** numeric columns come back from PostgreSQL as text. */
const money = { to: (v?: number | null) => v, from: (v: string | null) => (v === null ? null : Number(v)) };

/**
 * What an insurance work item records beyond the ticket itself: the rest of the vehicle details and the cover the
 * customer wants next. One row per work item. Customer, registration number and the current policy stay on the ticket
 * (renewals and expiry tracking read them there), so nothing is stored twice.
 */
@Entity({ schema: SCHEMA, name: 'insurance_details' })
@Check('CHK_insurance_details_vehicle_type', `"vehicle_type" IN (${list(VEHICLE_TYPES)})`)
@Check('CHK_insurance_details_duration', `"plan_duration_years" BETWEEN 1 AND 3`)
@Check('CHK_insurance_details_deductible', `"voluntary_deductible" IN (0, 500, 750, 1000, 1500, 2000, 2500, 3000)`)
@Check('CHK_insurance_details_discount', `"discount_percent" BETWEEN 0 AND 100`)
@Check('CHK_insurance_details_year', `"vehicle_year" BETWEEN 1950 AND 2100`)
@Check('CHK_insurance_details_fuel_v2', `"fuel_type" IN (${list(FUEL_TYPES)})`)
@Check('CHK_insurance_details_cover_v3', `"new_cover_type" IN (${list(COVER_TYPES)})`)
@Check('CHK_insurance_details_idv', `"new_idv" >= 10000`)
@Check('CHK_insurance_details_idv_required', `"new_cover_type" = 'Third Party' OR "new_idv" IS NOT NULL`)
@Check('CHK_insurance_details_usage_v2', `"vehicle_usage" IN (${list(VEHICLE_USAGES)})`)
@Check('CHK_insurance_details_owner_type', `"owner_type" IN (${list(OWNER_TYPES)})`)
@Check('CHK_insurance_details_manufacture', `"manufacture_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`)
export class InsuranceDetails {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_insurance_details' })
  ticketId: string;

  @OneToOne(() => Ticket, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'ticket_id', foreignKeyConstraintName: 'FK_insurance_details_ticket' })
  ticket?: Ticket;

  @Column({ type: 'varchar', length: 20, nullable: true })
  vehicleType: string | null;

  @Column({ type: 'smallint', nullable: true })
  vehicleYear: number | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  fuelType: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  vehicleColour: string | null;

  @Index('IDX_insurance_details_chassis')
  @Column({ type: 'varchar', length: 30, nullable: true })
  chassisNumber: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  engineNumber: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  ownerAddress: string | null;

  @Column({ type: 'varchar', length: 60, nullable: true })
  ownerCity: string | null;

  @Column({ type: 'varchar', length: 6, nullable: true })
  ownerPincode: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  kycStatus: string | null;

  @Column({ type: 'varchar', length: 20 })
  newCoverType: string;

  @Column({ type: 'numeric', precision: 12, scale: 2, nullable: true, transformer: money })
  newIdv: number | null;

  @Column({ type: 'text', array: true, default: () => `'{}'` })
  preferredInsurers: string[];

  @Column({ type: 'text', array: true, default: () => `'{}'` })
  addOns: string[];

  @Column({ type: 'text', array: true, default: () => `'{}'` })
  accidentCovers: string[];

  @Column({ type: 'text', array: true, default: () => `'{}'` })
  accessoryCovers: string[];

  @Column({ type: 'varchar', length: 20, nullable: true })
  vehicleUsage: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  variant: string | null;

  @Column({ type: 'date', nullable: true })
  registrationDate: string | null;

  @Column({ type: 'varchar', length: 7, nullable: true })
  manufactureMonth: string | null;

  @Column({ type: 'date', nullable: true })
  tpExpiryDate: string | null;

  @Column({ type: 'boolean', nullable: true })
  claimMade: boolean | null;

  @Column({ type: 'varchar', length: 12, nullable: true })
  ownerType: string | null;

  @Column({ type: 'boolean', nullable: true })
  ownershipTransfer: boolean | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  previousOwnerName: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  previousOwnerAddress: string | null;

  @Column({ type: 'varchar', length: 60, nullable: true })
  previousOwnerCity: string | null;

  @Column({ type: 'varchar', length: 6, nullable: true })
  previousOwnerPincode: string | null;

  @Column({ type: 'varchar', length: 15, nullable: true })
  previousOwnerPhone: string | null;

  @Column({ type: 'smallint', nullable: true })
  planDurationYears: number | null;

  @Column({ type: 'integer', nullable: true })
  voluntaryDeductible: number | null;

  @Column({ type: 'smallint', nullable: true })
  discountPercent: number | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

@Entity({ schema: SCHEMA, name: 'insurance_nominees' })
@Check('CHK_insurance_nominees_relationship', `"relationship" IN (${list(NOMINEE_RELATIONSHIPS)})`)
@Check('CHK_insurance_nominees_age', `"age" BETWEEN 1 AND 120`)
export class InsuranceNominee {
  @PrimaryColumn({ type: 'uuid', primaryKeyConstraintName: 'PK_insurance_nominees' })
  ticketId: string;

  @OneToOne(() => InsuranceDetails, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'ticket_id', foreignKeyConstraintName: 'FK_insurance_nominees_details' })
  details?: InsuranceDetails;

  @Column({ type: 'varchar', length: 80 })
  fullName: string;

  @Column({ type: 'varchar', length: 20 })
  relationship: string;

  @Column({ type: 'smallint' })
  age: number;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
