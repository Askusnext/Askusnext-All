import { REFERRAL_MAX, referralCommission, referralTooHigh } from './quotation-comparison';
import { BadRequestException } from '@nestjs/common';
import type { Cashback } from './cashback';

/** How a cashback or commission was paid. Cash and cheque need no payment screenshot; the others do. */
export const PAY_MODES = ['UPI', 'Bank Transfer', 'Cheque', 'Cash', 'Online payment link'] as const;
/** How the customer paid for the policy. */
export const CUSTOMER_PAY_MODES = ['UPI', 'NEFT', 'Card', 'Cheque', 'Cash', 'Online payment link'] as const;
const needsProof = (mode?: string) => !!mode && mode !== 'Cash' && mode !== 'Cheque';

/** The policy the insurer actually issued: filled in when the work is done, and needed before an insurance item can close. */
export interface NewPolicy {
  insurer?: string;
  policyNumber?: string;
  coverType?: string;
  startDate?: string;
  expiryDate?: string;
  idv?: number;
  ncbPercent?: number;
  netPremium?: number;
  gst?: number;
  totalPremium?: number;
  /** What the insurer pays Askus on this policy. Not needed for closing. */
  totalCommission?: number;
  internalNotes?: string;
  /** Cashback given to the customer. */
  hasCashback?: boolean;
  cashbackAmount?: number;
  cashbackMode?: string;
  /** UTR / cheque number, or the payment link for an online payment. */
  cashbackReference?: string;
  cashbackPaidOn?: string;
  /** How the customer paid for the policy. */
  customerPayMode?: string;
  /** An Askus employee paid the insurer online for the customer: who, and whether the customer has given them the money. */
  paidByStaff?: boolean;
  staffPayerId?: string;
  staffPayerName?: string;
  staffRepaid?: boolean;
  /** How the customer paid that money. */
  staffRepaidMode?: string;
  /** The customer came through an Askus Partner, who is owed a commission. */
  isReferral?: boolean;
  referralPartnerId?: string;
  referralPartnerName?: string;
  referralCommission?: number;
  referralMode?: string;
  referralReference?: string;
  referralPaidOn?: string;
}

const TEXT = { insurer: 'Insurer', policyNumber: 'Policy number', coverType: 'Cover type' } as const;
const NOTES_MAX = 1000;
const DATES = { startDate: 'Start date', expiryDate: 'Expiry date' } as const;
const MONEY = { idv: 'IDV', netPremium: 'Net premium', gst: 'GST', totalPremium: 'Total premium' } as const;
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v).toISOString().startsWith(v);

/** Cleans what the client sent. Saving may leave fields empty; closing is what insists on all of them. */
export function parseNewPolicy(input: unknown, savedReferral?: number): NewPolicy | null {
  if (input == null) return null;
  if (typeof input !== 'object' || Array.isArray(input)) throw new BadRequestException('New policy details are not valid.');
  const src = input as Record<string, unknown>;
  const out: NewPolicy = {};
  for (const k of Object.keys(TEXT) as (keyof typeof TEXT)[]) {
    const v = typeof src[k] === 'string' ? (src[k] as string).trim() : '';
    if (v) out[k] = v.slice(0, 80);
  }
  const notes = typeof src.internalNotes === 'string' ? src.internalNotes.trim() : '';
  if (notes) out.internalNotes = notes.slice(0, NOTES_MAX);
  for (const k of Object.keys(DATES) as (keyof typeof DATES)[]) {
    const v = typeof src[k] === 'string' ? (src[k] as string).slice(0, 10) : '';
    if (v) {
      if (!isDate(v)) throw new BadRequestException(`${DATES[k]} is not a valid date.`);
      out[k] = v;
    }
  }
  for (const k of [...Object.keys(MONEY), 'ncbPercent'] as (keyof typeof MONEY | 'ncbPercent')[]) {
    const raw = src[k];
    if (raw === '' || raw == null) continue;
    const n = Number(raw);
    const max = k === 'ncbPercent' ? 100 : 100_000_000;
    if (!Number.isFinite(n) || n < 0 || n > max) throw new BadRequestException(`${k === 'ncbPercent' ? 'NCB %' : MONEY[k]} is not valid.`);
    out[k] = n;
  }
  if (typeof src.hasCashback === 'boolean') out.hasCashback = src.hasCashback;
  if (typeof src.isReferral === 'boolean') out.isReferral = src.isReferral;
  for (const [k, max] of [['cashbackAmount', 10_000_000], ['referralCommission', 10_000_000], ['totalCommission', 10_000_000]] as const) {
    const raw = src[k];
    if (raw === '' || raw == null) continue;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > max) throw new BadRequestException(`${{ cashbackAmount: 'Cashback amount', referralCommission: 'Referral commission', totalCommission: 'Total commission' }[k]} is not valid.`);
    out[k] = n;
  }
  if (referralTooHigh(out.referralCommission, savedReferral)) throw new BadRequestException(`The referral commission can be at most ₹${REFERRAL_MAX.toLocaleString('en-IN')}.`);
  if (typeof src.customerPayMode === 'string' && src.customerPayMode) {
    if (!(CUSTOMER_PAY_MODES as readonly string[]).includes(src.customerPayMode)) throw new BadRequestException('Choose the customer\'s payment method from the list.');
    out.customerPayMode = src.customerPayMode;
  }
  if (typeof src.paidByStaff === 'boolean') out.paidByStaff = src.paidByStaff;
  if (out.paidByStaff) {
    if (typeof src.staffPayerId === 'string' && /^[0-9a-f-]{36}$/i.test(src.staffPayerId)) out.staffPayerId = src.staffPayerId;
    if (typeof src.staffRepaid === 'boolean') out.staffRepaid = src.staffRepaid;
    if (out.staffRepaid && src.staffRepaidMode) {
      if (!(CUSTOMER_PAY_MODES as readonly unknown[]).includes(src.staffRepaidMode)) throw new BadRequestException('Choose how the customer paid the employee from the list.');
      out.staffRepaidMode = src.staffRepaidMode as string;
    }
  }
  for (const k of ['cashbackMode', 'referralMode'] as const) {
    const v = typeof src[k] === 'string' ? (src[k] as string) : '';
    if (v) { if (!(PAY_MODES as readonly string[]).includes(v)) throw new BadRequestException('Choose a payment mode from the list.'); out[k] = v; }
  }
  for (const k of ['cashbackReference', 'referralReference'] as const) {
    const v = typeof src[k] === 'string' ? (src[k] as string).trim() : '';
    if (v) out[k] = v.slice(0, 300);
  }
  for (const k of ['cashbackPaidOn', 'referralPaidOn'] as const) {
    const v = typeof src[k] === 'string' ? (src[k] as string).slice(0, 10) : '';
    if (v) { if (!isDate(v)) throw new BadRequestException('The payment date is not valid.'); out[k] = v; }
  }
  if (typeof src.referralPartnerId === 'string' && /^[0-9a-f-]{36}$/i.test(src.referralPartnerId)) out.referralPartnerId = src.referralPartnerId;
  if (typeof src.referralPartnerName === 'string') out.referralPartnerName = src.referralPartnerName.slice(0, 120);
  if (out.startDate && out.expiryDate && out.expiryDate <= out.startDate) throw new BadRequestException('The expiry date must be after the start date.');
  return out;
}

/** A commission too small to share: the partner is owed nothing, unless staff entered an amount all the same. */
export const noReferralDue = (p: Pick<NewPolicy, 'totalCommission' | 'referralCommission'>) =>
  p.totalCommission != null && referralCommission(p.totalCommission) === 0 && !p.referralCommission;

/** The work item's own referral counts too: one chosen after these details were saved still needs its commission. */
export const withReferral = (p: NewPolicy | null | undefined, partnerId?: string | null, partnerName?: string | null): NewPolicy | null | undefined =>
  partnerId ? { ...p, isReferral: true, referralPartnerId: partnerId, referralPartnerName: partnerName ?? p?.referralPartnerName } : p;

/** An employee paid for the customer: what is still open until the customer's money is in, with its proof (none for cash or cheque). */
export function missingRepayment(p: NewPolicy | null | undefined, docs: { type: string }[] = []): string[] {
  if (!p?.paidByStaff) return [];
  const miss: string[] = [];
  if (!p.staffPayerId) miss.push('Employee who paid');
  if (!p.staffRepaid) return [...miss, 'Money received from the customer'];
  if (!p.staffRepaidMode) miss.push('How the customer paid the employee');
  if (needsProof(p.staffRepaidMode) && !docs.some((d) => d.type === 'PaymentProof')) miss.push('Customer payment screenshot');
  return miss;
}

/** Left out of the lock on a resolved work item: names follow their ids, and notes are not a figure. */
const NOT_LOCKED = ['staffPayerName', 'referralPartnerName', 'checklistCompleted', 'internalNotes'];

/** Details already filled in that this save would change. On a resolved work item only what is still empty may be entered. */
export function changedDetails(before: NewPolicy | null | undefined, after: NewPolicy | null | undefined): string[] {
  const now = (after ?? {}) as Record<string, unknown>;
  return Object.entries(before ?? {}).filter(([k, v]) => {
    if (v == null || v === '' || NOT_LOCKED.includes(k) || now[k] === v) return false;
    // The money coming back to the employee, or a partner added to the work item, completes the details.
    return !(v === false && (k === 'staffRepaid' || k === 'isReferral') && now[k] === true);
  }).map(([k]) => k.replace(/([A-Z])/g, ' $1').toLowerCase());
}

/** What is still empty. Third Party has no IDV, so it is not asked for. */
export function missingNewPolicy(p: NewPolicy | null | undefined, docs: { type: string }[] = []): string[] {
  const v = p ?? {};
  const miss: string[] = [];
  for (const [k, label] of Object.entries({ ...TEXT, ...DATES })) if (!(v as Record<string, unknown>)[k]) miss.push(label);
  for (const [k, label] of Object.entries(MONEY)) {
    if (k === 'idv' && v.coverType === 'Third Party') continue;
    if ((v as Record<string, unknown>)[k] == null) miss.push(label);
  }
  if (v.ncbPercent == null) miss.push('NCB %');
  if (!v.internalNotes?.trim()) miss.push('Internal notes');
  const has = (type: string) => docs.some((d) => d.type === type);
  if (!has('PolicyCopy')) miss.push('Customer policy copy');
  if (!v.customerPayMode) miss.push('Customer payment method');
  miss.push(...missingRepayment(v, docs));

  const paid = (amount: number | undefined, mode: string | undefined, ref: string | undefined, on: string | undefined, proof: string, who: string) => {
    if (amount == null || amount <= 0) miss.push(`${who} amount`);
    if (!mode) miss.push(`${who} payment mode`);
    if (!on) miss.push(`${who} paid on`);
    if (needsProof(mode)) {
      if (!ref) miss.push(`${who} payment link / reference`);
      if (!has(proof)) miss.push(`${who} payment screenshot`);
    }
  };
  if (v.hasCashback) paid(v.cashbackAmount, v.cashbackMode, v.cashbackReference, v.cashbackPaidOn, 'CashbackProof', 'Cashback');
  if (v.isReferral) {
    if (!v.referralPartnerId) miss.push('Referral partner');
    if (!noReferralDue(v)) paid(v.referralCommission, v.referralMode, v.referralReference, v.referralPaidOn, 'CommissionProof', 'Commission');
  }
  return miss;
}

/** What closing needs in the form the cashback record keeps: taken from the New Policy Details instead of asking again. */
export function cashbackFromNewPolicy(p: NewPolicy | null | undefined): Cashback {
  const v = p ?? {};
  const pay = (mode?: string, ref?: string, on?: string) => ({ mode: mode ?? '', reference: ref || (mode === 'Cash' ? 'Cash' : ''), paidOn: on ?? '' });
  const customerAmount = v.hasCashback ? v.cashbackAmount ?? 0 : 0;
  const partnerAmount = v.isReferral ? v.referralCommission ?? 0 : 0;
  return {
    customerAmount, partnerAmount,
    partnerName: partnerAmount > 0 ? v.referralPartnerName ?? null : null,
    customerPayment: customerAmount > 0 ? pay(v.cashbackMode, v.cashbackReference, v.cashbackPaidOn) : null,
    partnerPayment: partnerAmount > 0 ? pay(v.referralMode, v.referralReference, v.referralPaidOn) : null,
  };
}
