import { diffAmounts, diffNamedAmounts, rupees, type AmountChange, type AmountSpec } from '../activity/amount-log';
import type { NewPolicy } from './new-policy';
import type { PremiumIntimationData, PremiumIntimationLine, PremiumIntimationTotals } from './premium-intimation';
import type { QuotationComparisonData, QuoteRow } from './quotation-comparison';

const NEW_POLICY: AmountSpec = {
  idv: ['IDV'], ncbPercent: ['NCB', 'percent'], netPremium: ['Net premium'], gst: ['GST'], totalPremium: ['Total premium'], totalCommission: ['Total commission'],
  cashbackAmount: ['Customer cashback'], cashbackMode: ['Customer cashback payment mode', 'text'],
  cashbackReference: ['Customer cashback reference', 'text'], cashbackPaidOn: ['Customer cashback paid on', 'text'],
  referralCommission: ['Referral commission'], referralPartnerName: ['Referral partner', 'text'], referralMode: ['Referral commission payment mode', 'text'],
  referralReference: ['Referral commission reference', 'text'], referralPaidOn: ['Referral commission paid on', 'text'],
};
/** Unticking "Cashback given" or the referral takes its amount away, even if the form still remembers it. */
const inForce = (p: NewPolicy | null | undefined) => p && {
  ...p,
  ...(p.hasCashback ? {} : { cashbackAmount: undefined, cashbackMode: undefined, cashbackReference: undefined, cashbackPaidOn: undefined }),
  ...(p.isReferral ? {} : { referralCommission: undefined, referralPartnerName: undefined, referralMode: undefined, referralReference: undefined, referralPaidOn: undefined }),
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
  const before = new Map((prev?.rows ?? []).map((r) => [quoteName(r).toLowerCase(), r]));
  const out: AmountChange[] = [];
  for (const r of next.rows) {
    const old = before.get(quoteName(r).toLowerCase());
    before.delete(quoteName(r).toLowerCase());
    if (old) out.push(...diffAmounts(old, r, QUOTE, `${quoteName(r)} quote: `));
    else out.push({ field: `${quoteName(r)} quote`, from: null, to: quoteText(r) });
  }
  for (const r of before.values()) out.push({ field: `${quoteName(r)} quote`, from: quoteText(r), to: null });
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
export const SENT_WHAT = { quotation: 'the quotation', premium_intimation: 'the Premium Intimation', payment_link: 'the payment link' } as const;
export type SentWhat = keyof typeof SENT_WHAT;
