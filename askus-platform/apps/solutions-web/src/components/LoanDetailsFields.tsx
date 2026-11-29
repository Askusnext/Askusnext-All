import type { CSSProperties, ReactNode } from 'react';
import { DatePicker, Form, Input, InputNumber, Select } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import FileField from './FileField';
import type { LoanDetails, Ticket } from '../types';

// These lists match what the database accepts.
const LOAN_TYPES = ['Personal', 'Home', 'Business', 'Vehicle', 'Education', 'Loan Against Property', 'Consumer Durable', 'Other'];
export const EMPLOYMENT_LABEL: Record<string, string> = {
  salaried_bank: 'Salaried (salary to bank)', salaried_cash: 'Salaried (cash)', self_employed: 'Self-employed',
  government: 'Government', psu: 'PSU', contract: 'Contract', daily_wage: 'Daily wage',
};
export const SALARY_MODE_LABEL: Record<string, string> = { bank_transfer: 'Bank transfer', cash: 'Cash', cheque: 'Cheque' };
const SALARIED = ['salaried_bank', 'salaried_cash', 'government', 'psu', 'contract'];
/** Employment types that normally have salary slips to give. */
const HAS_SLIPS = ['salaried_bank', 'government', 'psu', 'contract'];

const list = (v: string[]) => v.map((x) => ({ value: x, label: x }));
const named = (v: Record<string, string>) => Object.entries(v).map(([value, label]) => ({ value, label }));

const card: CSSProperties = { background: '#fff', borderRadius: 14, boxShadow: '0 2px 16px rgba(21,101,192,0.08)', padding: '20px 24px 8px', marginBottom: 16 };
const title: CSSProperties = { fontSize: 13, fontWeight: 700, color: '#1565C0', marginBottom: 16, paddingBottom: 10, borderBottom: '1px solid #e8f0fe' };
const grid: CSSProperties = { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0 16px' };
const item: CSSProperties = { marginBottom: 14 };
const wide: CSSProperties = { marginBottom: 14, gridColumn: '1 / -1' };
const full = { width: '100%' };

const Card = ({ heading, children }: { heading: string; children: ReactNode }) => (
  <div style={card}><div style={title}>{heading}</div><div style={grid}>{children}</div></div>
);

/** The whole loan application on one page. Customer name and mobile use the same fields as other work items. */
export default function LoanDetailsFields({ isEdit, mandatory }: { isEdit: boolean; mandatory: boolean }) {
  const form = Form.useFormInstance();
  const employment = Form.useWatch('employmentType', form) as string | undefined;
  const panTyped = Form.useWatch('loanPan', form) as string | undefined;
  // Older items have none of this yet: editing them forces nothing until it is started.
  const needed = mandatory || !!employment || !!panTyped;
  const required = needed ? [{ required: true, message: 'Required' }] : [];
  const dob = Form.useWatch('dateOfBirth', form) as Dayjs | undefined;
  const salaried = !!employment && SALARIED.includes(employment);
  const salariedRules = salaried ? [{ required: true, message: 'Required' }] : [];

  return (
    <>
      <Card heading="👤 Personal Details">
        <Form.Item name="ownerName" label="Full Name (as per PAN)" rules={[{ required: true, message: 'Required' }]} style={item}><Input placeholder="Full name" /></Form.Item>
        <Form.Item name="mobile" label="Mobile" rules={[{ required: true, message: 'Required' }, { pattern: /^(\+91[\s-]?)?[6-9]\d{9}$/, message: 'Enter a valid 10-digit mobile number' }]} style={item}><Input placeholder="10-digit mobile" /></Form.Item>
        <Form.Item name="dateOfBirth" label="Date of Birth (as per PAN)" rules={required} style={item}>
          <DatePicker style={full} format="DD/MM/YYYY" disabledDate={(d) => d.isAfter(dayjs().subtract(18, 'year'))} defaultPickerValue={dob ?? dayjs().subtract(30, 'year')} />
        </Form.Item>
        <Form.Item name="gender" label="Gender" style={item}><Select allowClear options={list(['Male', 'Female', 'Other'])} placeholder="Select" /></Form.Item>
        <Form.Item name="loanPan" label="PAN Number" normalize={(v: string) => v?.toUpperCase()} rules={[...required, { pattern: /^[A-Z]{5}\d{4}[A-Z]$/, message: 'Enter a valid PAN (ABCDE1234F)' }]} style={item}><Input maxLength={10} placeholder="ABCDE1234F" /></Form.Item>
        <Form.Item name="email" label="Email" rules={[{ type: 'email', message: 'Enter a valid email' }]} style={item}><Input placeholder="name@example.com" /></Form.Item>
        <Form.Item name="address" label="Current Address" rules={required} style={wide}><Input maxLength={300} placeholder="Door no., street, area" /></Form.Item>
        <Form.Item name="city" label="City" rules={required} style={item}><Input maxLength={60} placeholder="City" /></Form.Item>
        <Form.Item name="state" label="State" rules={required} style={item}><Input maxLength={60} placeholder="State" /></Form.Item>
        <Form.Item name="pincode" label="Pincode" rules={[...required, { pattern: /^\d{6}$/, message: 'Enter a 6-digit pincode' }]} style={item}><Input maxLength={6} placeholder="641001" /></Form.Item>
      </Card>

      <Card heading="💼 Employment and Income">
        <Form.Item name="employmentType" label="Employment Type" rules={required} style={item}><Select options={named(EMPLOYMENT_LABEL)} placeholder="Select" /></Form.Item>
        <Form.Item name="monthlyIncome" label="Monthly Income (INR)" rules={required} style={item}><InputNumber style={full} min={0} placeholder="35000" /></Form.Item>
        <Form.Item name="employerName" label={employment === 'self_employed' ? 'Business Name' : 'Employer Name'} rules={salariedRules} style={item}><Input maxLength={120} placeholder="Company or business" /></Form.Item>
        <Form.Item name="designation" label="Designation" style={item}><Input maxLength={80} placeholder="Designation" /></Form.Item>
        <Form.Item name="workExperienceYears" label="Work Experience (years)" style={item}><InputNumber style={full} min={0} max={60} step={0.5} placeholder="3" /></Form.Item>
        {employment !== 'self_employed' && (
          <>
            <Form.Item name="salaryPaymentMode" label="Salary Paid By" rules={salariedRules} style={item}><Select options={named(SALARY_MODE_LABEL)} placeholder="Select" /></Form.Item>
            <Form.Item name="salaryBank" label="Salary Bank" style={item}><Input maxLength={80} placeholder="Bank name" /></Form.Item>
          </>
        )}
      </Card>

      <Card heading="🏦 Loan Required">
        <Form.Item name="loanType" label="Loan Type" rules={[{ required: true, message: 'Required' }]} style={item}><Select options={list(LOAN_TYPES)} placeholder="Select loan type" /></Form.Item>
        <Form.Item name="loanAmount" label="Loan Amount (INR)" rules={required} style={item}><InputNumber style={full} min={1} placeholder="500000" /></Form.Item>
        <Form.Item name="tenureMonths" label="Tenure (months)" rules={required} style={item}><InputNumber style={full} min={1} max={480} precision={0} placeholder="36" /></Form.Item>
        <Form.Item name="existingEmi" label="Existing EMI per Month (INR)" style={item}><InputNumber style={full} min={0} placeholder="0 if none" /></Form.Item>
        <Form.Item name="loanLender" label="Preferred Bank / Lender" style={item}><Input maxLength={80} placeholder="Lender name" /></Form.Item>
        <Form.Item name="loanPurpose" label="Purpose" style={wide}><Input.TextArea rows={2} maxLength={300} placeholder="What the loan is for" /></Form.Item>
      </Card>

      {/* While editing, files are managed on the work item's Documents tab. */}
      {!isEdit && (
        <Card heading="📎 Documents">
          {(!employment || HAS_SLIPS.includes(employment)) && (
            <FileField name="docSalarySlips" label="Salary Slips (last 3)" min={employment ? 3 : 0} max={3} style={wide} />
          )}
          <FileField name="docBank" label="Bank Statement" min={1} max={5} style={item} />
          <FileField name="docAadhaar" label="Aadhaar (front and back)" min={1} max={2} style={item} />
          <FileField name="docPAN" label="PAN Card" min={1} style={item} />
          {employment === 'self_employed' && <FileField name="docITR" label="ITR (if available)" max={5} style={item} />}
          {(employment === 'salaried_cash' || employment === 'daily_wage') && <FileField name="docIncome" label="Salary certificate or vouchers (if any)" max={5} style={item} />}
          <FileField name="docOther" label="Other Documents" max={5} style={item} />
        </Card>
      )}
    </>
  );
}

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const num = (v: unknown) => (typeof v === 'number' ? v : undefined);

/** Form values to the record the API stores. Null when none of the application was filled in (older items). */
export function toLoanDetails(v: Record<string, any>): LoanDetails | null {
  if (!v.employmentType && !v.loanPan) return null;
  const selfEmployed = v.employmentType === 'self_employed';
  return {
    loanType: v.loanType, amount: v.loanAmount, tenureMonths: v.tenureMonths, purpose: text(v.loanPurpose), existingEmi: num(v.existingEmi), lender: text(v.loanLender),
    dateOfBirth: v.dateOfBirth ? (v.dateOfBirth as Dayjs).format('YYYY-MM-DD') : '', gender: v.gender || undefined, panNumber: v.loanPan,
    email: text(v.email), address: v.address, city: v.city, state: v.state, pincode: v.pincode,
    employmentType: v.employmentType, employerName: text(v.employerName), designation: text(v.designation),
    workExperienceYears: num(v.workExperienceYears), monthlyIncome: v.monthlyIncome,
    // A self-employed person has no salary, whatever was chosen before switching.
    salaryPaymentMode: selfEmployed ? undefined : v.salaryPaymentMode || undefined, salaryBank: selfEmployed ? undefined : text(v.salaryBank),
  };
}

/** The saved record (or the few fields an older item has) back to form values. */
export function fromLoan(t: Ticket): Record<string, unknown> {
  const d = t.loanDetails;
  if (!d) {
    const old = t.loanTicketData;
    return old ? { loanType: old.loanType, loanAmount: old.loanAmount, loanLender: old.lender, loanPurpose: old.description } : {};
  }
  return {
    loanType: d.loanType, loanAmount: d.amount, tenureMonths: d.tenureMonths, loanPurpose: d.purpose ?? undefined, existingEmi: d.existingEmi ?? undefined, loanLender: d.lender ?? undefined,
    dateOfBirth: d.dateOfBirth ? dayjs(d.dateOfBirth) : undefined, gender: d.gender ?? undefined, loanPan: d.panNumber, email: d.email ?? undefined,
    address: d.address, city: d.city, state: d.state, pincode: d.pincode, employmentType: d.employmentType, employerName: d.employerName ?? undefined,
    designation: d.designation ?? undefined, workExperienceYears: d.workExperienceYears ?? undefined, monthlyIncome: d.monthlyIncome,
    salaryPaymentMode: d.salaryPaymentMode ?? undefined, salaryBank: d.salaryBank ?? undefined,
  };
}
