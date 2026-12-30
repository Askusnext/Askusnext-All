import { REFERRAL_MAX, referralCommission, referralTooHigh } from './quotation-comparison';
import { BadRequestException } from '@nestjs/common';
import type { Cashback } from './cashback';

/** How a cashback or commission was paid. Cash and cheque need no payment screenshot; the others do. */
export const PAY_MODES = ['UPI', 'Bank Transfer', 'Cheque', 'Cash', 'Online payment link'] as const;
/** How the customer paid for the policy. */
export const CUSTOMER_PAY_MODES = ['UPI', 'NEFT', 'Card', 'Cheque', 'Cash', 'Online payment link'] as const;
/** name@bank, the way UPI IDs are written. */
const UPI_ID = /^[\w.-]{2,}@[a-z][a-z0-9.-]+$/i;
const needsProof = (mode?: string) => !!mode && mode !== 'Cash' && mode !== 'Cheque';

/** The policy the insurer actually issued: filled in when the work is done, and needed before an insurance item can close. */
export interface NewPolicy {
  insurer?: string;
  policyNumber?: string;
  coverType?: string;
  startDate?: string;
  expiryDate?: string;
  /** Someone checked the policy copy: it really does start before the old policy ends. */
  overlapOk?: boolean;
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
  /** One way only: taken off what the customer pays, or the customer pays in full and it is sent to them. Not known on older details. */
  cashbackGiven?: 'discount' | 'sent';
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
  /** How the customer paid that money, and the proof of it when it was not cash or a cheque. */
  staffRepaidMode?: string;
  /** The UPI ID it came from; only for UPI, and may be left empty. */
  staffRepaidUpiId?: string;
  staffRepaidReference?: string;
  staffRepaidOn?: string;
  /** The customer came through an Askus Partner, who is owed a commission. */
  isReferral?: boolean;
  referralPartnerId?: string;
  referralPartnerName?: string;
  referralCommission?: number;
  /** 'discount': the partner's share was kept back from what the customer paid, so less came in and nothing is sent. Otherwise it is paid to them. */
  referralGiven?: 'discount' | 'sent';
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
  if (src.overlapOk === true) out.overlapOk = true;
  if (typeof src.hasCashback === 'boolean') out.hasCashback = src.hasCashback;
  if (src.cashbackGiven === 'discount' || src.cashbackGiven === 'sent') out.cashbackGiven = src.cashbackGiven;
  if (src.referralGiven === 'discount' || src.referralGiven === 'sent') out.referralGiven = src.referralGiven;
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
    // Cash and cheque have no online payment to describe.
    if (needsProof(out.staffRepaidMode)) {
      const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
      const upi = out.staffRepaidMode === 'UPI' ? text(src.staffRepaidUpiId) : '';
      if (upi && (upi.length > 100 || !UPI_ID.test(upi))) throw new BadRequestException('The customer\'s UPI ID is not valid. It looks like name@bank.');
      if (upi) out.staffRepaidUpiId = upi;
      const reference = text(src.staffRepaidReference);
      if (reference) out.staffRepaidReference = reference.slice(0, 300);
      const on = text(src.staffRepaidOn).slice(0, 10);
      if (on) { if (!isDate(on)) throw new BadRequestException('The payment date is not valid.'); out.staffRepaidOn = on; }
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
  // Taken off the payment: nothing was sent, so there is no payment to describe.
  if (out.cashbackGiven === 'discount') { delete out.cashbackMode; delete out.cashbackReference; delete out.cashbackPaidOn; }
  if (out.referralGiven === 'discount') { delete out.referralMode; delete out.referralReference; delete out.referralPaidOn; }
  if (typeof src.referralPartnerId === 'string' && /^[0-9a-f-]{36}$/i.test(src.referralPartnerId)) out.referralPartnerId = src.referralPartnerId;
  if (typeof src.referralPartnerName === 'string') out.referralPartnerName = src.referralPartnerName.slice(0, 120);
  if (out.startDate && out.expiryDate && out.expiryDate <= out.startDate) throw new BadRequestException('The expiry date must be after the start date.');
  return out;
}

/** The steps the No Claim Bonus goes up in. */
export const NCB_STEPS = [0, 20, 25, 35, 45, 50];
const LONGEST_YEARS = 5;
const SHORTEST_DAYS = 28;
const dayAfter = (day: string, days: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const inYears = (day: string, years: number) => { const d = new Date(`${day}T00:00:00Z`); d.setUTCFullYear(d.getUTCFullYear() + years); return d.toISOString().slice(0, 10); };
const shown = (day: string) => day.split('-').reverse().join('/');

/** One full year or several, less the last day: 27/12/2026 to 26/12/2027. */
export const wholeYears = (p: Pick<NewPolicy, 'startDate' | 'expiryDate'>) => !p.startDate || !p.expiryDate
  || [1, 2, 3, 4, 5].some((y) => dayAfter(inYears(p.startDate!, y), -1) === p.expiryDate || inYears(p.startDate!, y) === p.expiryDate);

export interface PolicyProblem { keys: (keyof NewPolicy)[]; text: string }
/** What cannot be right in the details entered, whatever is still empty. `previousExpiry` is the old policy's last day. Same rule on the server and in the app. */
export function policyProblems(p: NewPolicy, today: string, previousExpiry?: string): PolicyProblem[] {
  const out: PolicyProblem[] = [];
  const { netPremium: net, gst, totalPremium: total, startDate: start, expiryDate: expiry } = p;
  const rs = (n: number) => `₹${(Math.round(n * 100) / 100).toLocaleString('en-IN')}`;
  if (net != null && gst != null && total != null && Math.abs(net + gst - total) > 1.01) {
    out.push({ keys: ['netPremium', 'gst', 'totalPremium'], text: `Net premium ${rs(net)} and GST ${rs(gst)} add up to ${rs(net + gst)}, not ${rs(total)}.` });
  }
  if (p.ncbPercent != null && !NCB_STEPS.includes(p.ncbPercent)) out.push({ keys: ['ncbPercent'], text: `NCB is ${NCB_STEPS.slice(0, -1).join(', ')} or ${NCB_STEPS.at(-1)}%, not ${p.ncbPercent}%.` });
  if (start && expiry && expiry < dayAfter(start, SHORTEST_DAYS - 1)) out.push({ keys: ['startDate', 'expiryDate'], text: `A policy from ${shown(start)} to ${shown(expiry)} is too short. Check both dates.` });
  if (start && expiry && expiry > inYears(start, LONGEST_YEARS)) out.push({ keys: ['startDate', 'expiryDate'], text: `A policy from ${shown(start)} to ${shown(expiry)} is longer than ${LONGEST_YEARS} years. Check both dates.` });
  if (p.cashbackPaidOn && p.cashbackPaidOn > today) out.push({ keys: ['cashbackPaidOn'], text: 'The date the cashback was paid cannot be in the future.' });
  if (p.referralPaidOn && p.referralPaidOn > today) out.push({ keys: ['referralPaidOn'], text: 'The date the referral commission was paid cannot be in the future.' });
  if (p.staffRepaidOn && p.staffRepaidOn > today) out.push({ keys: ['staffRepaidOn'], text: 'The date the customer paid the employee cannot be in the future.' });
  if (start && previousExpiry && start <= previousExpiry && !p.overlapOk) {
    out.push({ keys: ['startDate', 'overlapOk'], text: `The new policy starts on ${shown(start)}, but the old one runs until ${shown(previousExpiry)}. Check the policy copy: it should start on ${shown(dayAfter(previousExpiry, 1))}.` });
  }
  return out;
}

/** How much more than the commission is given away, as cashback and referral commission together. */
export const givenBeyondCommission = (p: NewPolicy | null | undefined) =>
  p?.totalCommission == null ? 0 : Math.max(0, Math.round(((p.hasCashback ? p.cashbackAmount ?? 0 : 0) + (p.isReferral ? p.referralCommission ?? 0 : 0) - p.totalCommission) * 100) / 100);

/** Refuses details that cannot be right. Ones saved before these rules may stay until they are changed. */
export function assertPolicyDetails(p: NewPolicy | null, before: NewPolicy | null | undefined, today: string, previousExpiry?: string) {
  if (!p) return;
  const wrong = policyProblems(p, today, previousExpiry).find(({ keys }) => keys.some((k) => (p[k] ?? null) !== (before?.[k] ?? null)));
  if (wrong) throw new BadRequestException(wrong.text);
}

export function assertWithinCommission(p: NewPolicy | null, before?: NewPolicy | null) {
  const over = givenBeyondCommission(p);
  // Details saved before this rule stay as they are, as long as the loss does not grow.
  if (over > 0 && over > givenBeyondCommission(before)) {
    throw new BadRequestException(`The cashback and referral commission together are ₹${over.toLocaleString('en-IN')} more than the total commission of ₹${p!.totalCommission!.toLocaleString('en-IN')}.`);
  }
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
  if (needsProof(p.staffRepaidMode)) {
    if (!p.staffRepaidOn) miss.push('Date the customer paid the employee');
    if (!p.staffRepaidReference) miss.push('Customer payment link / reference');
    if (!docs.some((d) => d.type === 'PaymentProof')) miss.push('Customer payment screenshot');
  }
  return miss;
}

/** Left out of the lock on a resolved work item: names follow their ids, and notes are not a figure. */
const NOT_LOCKED = ['staffPayerName', 'referralPartnerName', 'checklistCompleted', 'internalNotes', 'overlapOk'];

/** Details already filled in that this save would change. On a resolved work item only what is still empty may be entered. */
export function changedDetails(before: NewPolicy | null | undefined, after: NewPolicy | null | undefined): string[] {
  const now = (after ?? {}) as Record<string, unknown>;
  return Object.entries(before ?? {}).filter(([k, v]) => {
    if (v == null || v === '' || NOT_LOCKED.includes(k) || now[k] === v) return false;
    // Saying that it was a discount takes away the payment entered for it.
    if (now.cashbackGiven === 'discount' && before?.cashbackGiven == null && ['cashbackMode', 'cashbackReference', 'cashbackPaidOn'].includes(k)) return false;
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
  // Without the commission there is no telling whether more is given away than was earned.
  if (v.totalCommission == null && (v.hasCashback || v.isReferral)) miss.push('Total commission');

  const paid = (amount: number | undefined, mode: string | undefined, ref: string | undefined, on: string | undefined, proof: string, who: string) => {
    if (amount == null || amount <= 0) miss.push(`${who} amount`);
    if (!mode) miss.push(`${who} payment mode`);
    if (!on) miss.push(`${who} paid on`);
    if (needsProof(mode)) {
      if (!ref) miss.push(`${who} payment link / reference`);
      if (!has(proof)) miss.push(`${who} payment screenshot`);
    }
  };
  if (v.hasCashback && v.cashbackGiven !== 'sent') {
    if (!v.cashbackAmount) miss.push('Cashback amount');
    if (!v.cashbackGiven) miss.push('How the cashback is given');
  } else if (v.hasCashback) paid(v.cashbackAmount, v.cashbackMode, v.cashbackReference, v.cashbackPaidOn, 'CashbackProof', 'Cashback');
  if (v.isReferral) {
    if (!v.referralPartnerId) miss.push('Referral partner');
    if (v.referralGiven === 'discount') { if (!noReferralDue(v) && !v.referralCommission) miss.push('Commission amount'); }
    else if (!noReferralDue(v)) paid(v.referralCommission, v.referralMode, v.referralReference, v.referralPaidOn, 'CommissionProof', 'Commission');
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
    customerPayment: customerAmount > 0 && v.cashbackGiven !== 'discount' ? pay(v.cashbackMode, v.cashbackReference, v.cashbackPaidOn) : null,
    partnerPayment: partnerAmount > 0 && v.referralGiven !== 'discount' ? pay(v.referralMode, v.referralReference, v.referralPaidOn) : null,
  };
}
