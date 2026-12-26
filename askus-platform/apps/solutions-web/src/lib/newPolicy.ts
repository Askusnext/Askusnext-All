import type { QuoteRow } from '../types';
import { bookedVia, isThirdParty, quotePremium, referralCommission } from './quotes';

/** The policy the insurer issued. Every field has to be filled before an insurance work item can be closed. */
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
  customerPayMode?: string;
  /** An Askus employee paid the insurer online for the customer: who, and whether the customer has given them the money. */
  paidByStaff?: boolean;
  staffPayerId?: string;
  staffPayerName?: string;
  staffRepaid?: boolean;
  /** How the customer paid that money. */
  staffRepaidMode?: string;
  hasCashback?: boolean;
  cashbackAmount?: number;
  cashbackMode?: string;
  /** UTR / cheque number, or the payment link for an online payment. */
  cashbackReference?: string;
  cashbackPaidOn?: string;
  isReferral?: boolean;
  referralPartnerId?: string;
  referralPartnerName?: string;
  referralCommission?: number;
  referralMode?: string;
  referralReference?: string;
  referralPaidOn?: string;
}

/** How a cashback or commission can be paid. Cash and cheque need no payment screenshot; the others do. */
export const PAY_MODES = ['UPI', 'Bank Transfer', 'Cheque', 'Cash', 'Online payment link'];
/** How the customer can pay for the policy. */
export const CUSTOMER_PAY_MODES = ['UPI', 'NEFT', 'Card', 'Cheque', 'Cash', 'Online payment link'];
export const needsProof = (mode?: string) => !!mode && mode !== 'Cash' && mode !== 'Cheque';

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
  if (v.hasCashback) paid('Cashback', v.cashbackAmount, v.cashbackMode, v.cashbackReference, v.cashbackPaidOn, 'CashbackProof');
  if (v.isReferral) {
    if (!v.referralPartnerId) miss.push('Referral partner');
    if (!noReferralDue(v)) paid('Commission', v.referralCommission, v.referralMode, v.referralReference, v.referralPaidOn, 'CommissionProof');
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
  if (needsProof(p.staffRepaidMode) && !docs.some((d) => d.type === 'PaymentProof')) miss.push('Customer payment screenshot');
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
export function fromQuote(r: QuoteRow, now: { cashbackPaid?: boolean; idv?: number } = {}) {
  const premium = quotePremium(r);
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
