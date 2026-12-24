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
  /** Staff ticked that everything on this tab has been checked. */
  checklistCompleted?: boolean;
  internalNotes?: string;
  customerPayMode?: string;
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
    paid('Commission', v.referralCommission, v.referralMode, v.referralReference, v.referralPaidOn, 'CommissionProof');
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
  miss.push(...missingPayouts(v, docs));
  return miss;
}
