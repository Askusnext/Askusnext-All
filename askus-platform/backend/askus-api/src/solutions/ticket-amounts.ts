import { diffAmounts, diffNamedAmounts, rupees, type AmountChange, type AmountSpec } from '../activity/amount-log';
import type { NewPolicy } from './new-policy';
import type { PremiumIntimationData, PremiumIntimationLine, PremiumIntimationTotals } from './premium-intimation';
import { bookedVia, companyKey, quoteKey, type QuotationComparisonData, type QuoteRow } from './quotation-comparison';

const NEW_POLICY: AmountSpec = {
  idv: ['IDV'], ncbPercent: ['NCB', 'percent'], netPremium: ['Net premium'], gst: ['GST'], totalPremium: ['Total premium'], totalCommission: ['Total commission'],
  staffPayerName: ['Paid by Askus employee', 'text'], staffRepaid: ['Customer\'s money received by the employee', 'text'], staffRepaidMode: ['Customer paid the employee by', 'text'],
  staffRepaidUpiId: ['Customer\'s UPI ID', 'text'], staffRepaidReference: ['Customer\'s payment to the employee, reference', 'text'], staffRepaidOn: ['Customer paid the employee on', 'text'],
  cashbackAmount: ['Customer cashback'], cashbackGiven: ['Customer cashback given', 'text'], cashbackMode: ['Customer cashback payment mode', 'text'],
  cashbackReference: ['Customer cashback reference', 'text'], cashbackPaidOn: ['Customer cashback paid on', 'text'],
  referralCommission: ['Referral commission'], referralGiven: ['Referral commission given', 'text'], referralPartnerName: ['Referral partner', 'text'], referralMode: ['Referral commission payment mode', 'text'],
  referralReference: ['Referral commission reference', 'text'], referralPaidOn: ['Referral commission paid on', 'text'],
};
/** Unticking "Cashback given" or the referral takes its amount away, even if the form still remembers it. */
const inForce = (p: NewPolicy | null | undefined) => p && {
  ...p,
  staffRepaid: p.paidByStaff && p.staffRepaid != null ? (p.staffRepaid ? 'Yes' : 'No') : undefined,
  cashbackGiven: p.cashbackGiven && (p.cashbackGiven === 'sent' ? 'Sent separately' : 'Taken off the payment'),
  referralGiven: p.referralGiven && (p.referralGiven === 'sent' ? 'Paid separately' : 'Taken off the payment'),
  ...(p.hasCashback ? {} : { cashbackAmount: undefined, cashbackGiven: undefined, cashbackMode: undefined, cashbackReference: undefined, cashbackPaidOn: undefined }),
  ...(p.isReferral ? {} : { referralCommission: undefined, referralGiven: undefined, referralPartnerName: undefined, referralMode: undefined, referralReference: undefined, referralPaidOn: undefined }),
};

export const PAYMENT_AMOUNTS: AmountSpec = {
  amount: ['Payment amount'], cashbackAmount: ['Cashback'], linkAmount: ['Payment link amount'],
  paymentMode: ['Payment mode', 'text'], transactionId: ['Transaction ID', 'text'],
};

/** What changed in one field of a work item. `collectedAmount` is left out: its own history row feeds the collection reports. */
export function ticketAmounts(key: string, prev: unknown, next: unknown): AmountChange[] {
  const isData = (v: unknown) => v == null || (typeof v === 'object' && !Array.isArray(v));
  if (!isData(prev) || !isData(next)) return [];
  const [a, b] = [prev as object | null, next as object | null];
  if (key === 'newPolicy') return diffAmounts(inForce(a as NewPolicy), inForce(b as NewPolicy), NEW_POLICY);
  if (key === 'payment') return diffAmounts(a, b, PAYMENT_AMOUNTS);
  if (key === 'cashback') return diffAmounts(a, b, { customerAmount: ['Closing record: customer cashback'], partnerAmount: ['Closing record: partner cashback'] });
  if (key === 'policy') return diffNamedAmounts(a, b, 'Previous policy: ');
  return diffNamedAmounts(a, b);
}

const QUOTE: AmountSpec = {
  idv: ['IDV'], basicOd: ['Basic OD'], odDiscount: ['OD discount', 'percent'], odPremium: ['OD premium'], tpPremium: ['TP premium'],
  policyAmount: ['Total premium'], odCommissionPct: ['OD commission', 'percent'], tpCommissionPct: ['TP commission', 'percent'],
  activityPoints: ['Activity points', 'number'], commission: ['Total commission'], offer: ['Customer discount'], payable: ['Customer pays'],
};
const quoteName = (r: QuoteRow) => `${r.insurer.trim()}${r.policyType === 'Third Party' ? ' (Third Party)' : ''}`;
const quoteText = (r: QuoteRow) => [
  ['total premium', r.policyAmount], ['commission', r.commission], ['customer discount', r.offer], ['customer pays', r.payable],
].filter(([, v]) => v != null).map(([k, v]) => `${k} ${rupees(v as number)}`).join(', ') || 'no amounts';

/** Our margin is the Super Admin's to see, so it is never written here. */
export function quoteAmounts(prev: QuotationComparisonData | null | undefined, next: QuotationComparisonData): AmountChange[] {
  const olds = [...(prev?.rows ?? [])];
  // A company quoted through more than one place is named with it.
  const several = (r: QuoteRow) => [prev?.rows ?? [], next.rows].some((rows) => rows.filter((x) => companyKey(x) === companyKey(r)).length > 1);
  const name = (r: QuoteRow) => `${quoteName(r)}${several(r) ? ` via ${bookedVia(r)}` : ''}`;
  const take = (key: (r: QuoteRow) => string, r: QuoteRow) => {
    const at = olds.findIndex((o) => key(o) === key(r));
    return at < 0 ? undefined : olds.splice(at, 1)[0];
  };
  // The same quote first; then, for a company quoted once before and after, one whose booking place was changed.
  const pairs = next.rows.map((r) => ({ r, old: take(quoteKey, r) }));
  const out: AmountChange[] = [];
  for (const { r, old: same } of pairs) {
    const old = same ?? (several(r) ? undefined : take(companyKey, r));
    if (old) out.push(...diffAmounts(old, r, QUOTE, `${name(r)} quote: `));
    else out.push({ field: `${name(r)} quote`, from: null, to: quoteText(r) });
  }
  for (const r of olds) out.push({ field: `${name(r)} quote`, from: quoteText(r), to: null });
  return out;
}

export function intimationAmounts(prev: (PremiumIntimationData & PremiumIntimationTotals) | null | undefined, next: PremiumIntimationData & PremiumIntimationTotals): AmountChange[] {
  const flat = (d: typeof prev) => {
    const o: Record<string, number> = {};
    const add = (side: string, rows?: PremiumIntimationLine[]) => { for (const r of rows ?? []) o[`${side} ${r.label}`] = (o[`${side} ${r.label}`] ?? 0) + Number(r.amount || 0); };
    add('OD', d?.odRows); add('TP', d?.tpRows);
    return o;
  };
  const [a, b] = [flat(prev), flat(next)];
  const lines: AmountSpec = Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].map((k) => [k, [k]]));
  return [
    ...diffAmounts(a, b, lines, 'Premium Intimation: '),
    ...diffAmounts(prev, next, { gstPercent: ['GST', 'percent'], totalPayable: ['Total payable'] }, 'Premium Intimation: '),
  ];
}

/** How something went to the customer. Staff press send in their own app, so what is known is that it was opened to send. */
export const SENT_VIA = {
  whatsapp: 'opened WhatsApp to send', sms: 'opened SMS to send', email: 'opened the email app to send', gmail: 'opened Gmail to send',
  telegram: 'opened Telegram to send', share: 'shared', copy_link: 'copied the link of', copy_message: 'copied the message with', copy_image: 'copied the picture of',
  qr: 'showed the QR code of', download: 'downloaded',
} as const;
export type SentVia = keyof typeof SENT_VIA;
export const SENT_WHAT = { quotation: 'the quotation', premium_intimation: 'the Premium Intimation', payment_link: 'the payment link', reminder: 'a reminder', policy_copy: 'the policy copy' } as const;
export type SentWhat = keyof typeof SENT_WHAT;
