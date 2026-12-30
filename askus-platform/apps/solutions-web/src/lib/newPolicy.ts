import type { QuoteRow } from '../types';
import { bookedVia, isThirdParty, quotePremium, referralCommission } from './quotes';

/** The policy the insurer issued. Every field has to be filled before an insurance work item can be closed. */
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
  hasCashback?: boolean;
  /** One way only: taken off what the customer pays, or the customer pays in full and it is sent to them. Not known on older details. */
  cashbackGiven?: 'discount' | 'sent';
  cashbackAmount?: number;
  cashbackMode?: string;
  /** UTR / cheque number, or the payment link for an online payment. */
  cashbackReference?: string;
  cashbackPaidOn?: string;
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

/** How a cashback or commission can be paid. Cash and cheque need no payment screenshot; the others do. */
export const PAY_MODES = ['UPI', 'Bank Transfer', 'Cheque', 'Cash', 'Online payment link'];
/** How the customer can pay for the policy. */
export const CUSTOMER_PAY_MODES = ['UPI', 'NEFT', 'Card', 'Cheque', 'Cash', 'Online payment link'];
/** name@bank, the way UPI IDs are written. */
export const UPI_ID = /^[\w.-]{2,}@[a-z][a-z0-9.-]+$/i;
export const needsProof = (mode?: string) => !!mode && mode !== 'Cash' && mode !== 'Cheque';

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

/** A commission too small to share: the partner is owed nothing, unless staff entered an amount all the same. */
export const noReferralDue = (p: Pick<NewPolicy, 'totalCommission' | 'referralCommission'>) =>
  p.totalCommission != null && referralCommission(p.totalCommission) === 0 && !p.referralCommission;

/** The work item's own referral counts too: one chosen after these details were saved still needs its commission. */
export const withReferral = (p?: NewPolicy | null, partnerId?: string | null): NewPolicy | null | undefined =>
  partnerId ? { ...p, isReferral: true, referralPartnerId: partnerId } : p;

/** What is still owed before a cashback or a referral commission counts as paid out: just these two, nothing else about the policy. */
export function missingPayouts(p?: NewPolicy | null, docs: { type: string }[] = []): string[] {
  const v = p ?? {};
  const miss: string[] = [];
  const has = (type: string) => docs.some((d) => d.type === type);
  const paid = (who: string, amount: number | undefined, mode: string | undefined, ref: string | undefined, on: string | undefined, proof: string) => {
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
  } else if (v.hasCashback) paid('Cashback', v.cashbackAmount, v.cashbackMode, v.cashbackReference, v.cashbackPaidOn, 'CashbackProof');
  if (v.isReferral) {
    if (!v.referralPartnerId) miss.push('Referral partner');
    if (v.referralGiven === 'discount') { if (!noReferralDue(v) && !v.referralCommission) miss.push('Commission amount'); }
    else if (!noReferralDue(v)) paid('Commission', v.referralCommission, v.referralMode, v.referralReference, v.referralPaidOn, 'CommissionProof');
  }
  return miss;
}

/** An employee paid for the customer: what is still open until the customer's money is in, with its proof (none for cash or cheque). */
export function missingRepayment(p?: NewPolicy | null, docs: { type: string }[] = []): string[] {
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

/** What is still empty (Third Party has no IDV). Same rule as the server. */
export function missingNewPolicy(p?: NewPolicy | null, docs: { type: string }[] = []): string[] {
  const v = p ?? {};
  const miss: string[] = [];
  const need: [keyof NewPolicy, string][] = [
    ['insurer', 'Insurer'], ['policyNumber', 'Policy number'], ['coverType', 'Cover type'], ['startDate', 'Start date'], ['expiryDate', 'Expiry date'],
    ['idv', 'IDV'], ['ncbPercent', 'NCB %'], ['netPremium', 'Net premium'], ['gst', 'GST'], ['totalPremium', 'Total premium'],
  ];
  for (const [k, label] of need) {
    if (k === 'idv' && v.coverType === 'Third Party') continue;
    if (v[k] == null || v[k] === '') miss.push(label);
  }
  if (!v.internalNotes?.trim()) miss.push('Internal notes');
  const has = (type: string) => docs.some((d) => d.type === type);
  if (!has('PolicyCopy')) miss.push('Customer policy copy');
  if (!v.customerPayMode) miss.push('Customer payment method');
  miss.push(...missingRepayment(v, docs));
  // Without the commission there is no telling whether more is given away than was earned.
  if (v.totalCommission == null && (v.hasCashback || v.isReferral)) miss.push('Total commission');
  miss.push(...missingPayouts(v, docs));
  return miss;
}

const sameName = (a?: string, b?: string) => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The companies in Internal Quotes, each once. */
export const quotedInsurers = (rows: QuoteRow[] = []): string[] =>
  rows.map((r) => r.insurer.trim()).filter((n, i, all) => n && all.findIndex((x) => sameName(x, n)) === i);

/** The quotes a company gave for this kind of cover: more than one when it was quoted through different places. */
export const quotesOf = (rows: QuoteRow[] = [], insurer?: string, cover?: string): QuoteRow[] =>
  rows.filter((r) => sameName(r.insurer, insurer) && (!cover || isThirdParty(r) === isThirdParty({ policyType: cover })));

/** How staff tell those quotes apart. */
export const quoteLabel = (r: QuoteRow) => [bookedVia(r), r.policyType, r.policyAmount != null && `₹${r.policyAmount.toLocaleString('en-IN')}`].filter(Boolean).join(' · ');

/** The quote behind a chosen insurer: the one with this very cover, else of its kind (Third Party or package), else its first. */
export function quoteFor(rows: QuoteRow[] = [], insurer?: string, cover?: string): QuoteRow | undefined {
  const own = rows.filter((r) => sameName(r.insurer, insurer));
  return (cover ? own.find((r) => r.policyType === cover) ?? own.find((r) => isThirdParty(r) === isThirdParty({ policyType: cover })) : undefined) ?? own[0];
}

/**
 * What a quote says about the policy. A figure the quote does not have comes back undefined, so one left over from another
 * insurer is cleared. The customer discount is the cashback, so the net payable is what the customer was quoted; one
 * already paid out is not touched. Policy number, dates and NCB are not in a quote.
 */
export function fromQuote(r: QuoteRow, now: { cashbackPaid?: boolean; idv?: number; goodsCarriage?: boolean } = {}) {
  const premium = quotePremium(r, now.goodsCarriage);
  return {
    ...(r.policyType ? { coverType: r.policyType } : {}),
    idv: isThirdParty(r) ? undefined : r.idv ?? now.idv,
    netPremium: premium?.net,
    gst: premium?.gst,
    totalPremium: r.policyAmount ?? premium?.total,
    totalCommission: r.commission,
    ...(now.cashbackPaid ? {} : { hasCashback: (r.offer ?? 0) > 0, cashbackAmount: r.offer || undefined }),
  } satisfies NewPolicy;
}
