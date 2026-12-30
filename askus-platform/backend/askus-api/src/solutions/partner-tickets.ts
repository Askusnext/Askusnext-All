import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { AuthUser } from '../common/access';
import { Role } from '../common/roles';
import type { NewPolicy } from './new-policy';
import { referrerOf } from './referral-commissions';
import type { ITicketDocument, Ticket, TicketType } from './solutions.entities';
import { isAdminOrSuper } from './ticket-access.service';

/** An Askus Partner with no staff role: they see only their own work, never someone else's. */
export const isPartnerOnly = (u: AuthUser) => u.roles.includes(Role.Agent) && !u.roles.includes(Role.Employee) && !isAdminOrSuper(u);

/** What a partner may raise: business for a customer. Everyday office work and support stay with staff. */
export const PARTNER_TYPES: TicketType[] = ['Insurance', 'Loans', 'CCBillPayment', 'CCSwipe'];

/** What a partner may fill in. Status, assignee, collected money, the issued policy and commissions are for staff. */
const PARTNER_FIELDS = [
  'title', 'ticketType', 'priority', 'dueDate', 'internalNotes', 'customerName', 'customerMobile', 'customerEmail',
  'vehicleRegNo', 'vehicleName', 'vehicleYear', 'vehicleFuelType', 'policy', 'insuranceDetails', 'loanDetails',
  'creditCardTicketData', 'isDraft', 'draftFormData',
];

/** Keeps only what a partner may send, and records them as the one who referred the customer. */
export function partnerBody(body: Record<string, any>, user: AuthUser, savedType?: TicketType): Record<string, any> {
  if (!PARTNER_TYPES.includes(body.ticketType ?? savedType)) throw new ForbiddenException('Askus Partners can create Insurance, Loan and Credit Card work items only.');
  const out: Record<string, any> = Object.fromEntries(PARTNER_FIELDS.filter((k) => body[k] !== undefined).map((k) => [k, body[k]]));
  if (body.isDraft === true) return out;
  const amount = body.payment?.amount ?? 0;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount < 0 || amount > 100_000_000) throw new BadRequestException('Total amount is not valid.');
  return { ...out, payment: { amount, paymentStatus: 'Pending' }, referredById: user.id };
}

/** Files that show what Askus earns or pays out. */
const STAFF_DOCUMENTS: ITicketDocument['type'][] = ['QuotationComparison', 'PremiumIntimation', 'PaymentProof', 'CashbackProof', 'CommissionProof'];
export const partnerMaySee = (doc: Pick<ITicketDocument, 'type'>) => !STAFF_DOCUMENTS.includes(doc.type);
/** The issued policy and the payment proofs are attached by staff. */
export const partnerMayAttach = (type: ITicketDocument['type']) => partnerMaySee({ type }) && type !== 'PolicyCopy';

const QUOTE_FIELDS = ['insurer', 'policyType', 'idv', 'odPremium', 'tpPremium', 'addons', 'policyAmount', 'offer', 'payable', 'paymentLink'];
const POLICY_FIELDS: (keyof NewPolicy)[] = ['insurer', 'policyNumber', 'coverType', 'startDate', 'expiryDate', 'idv', 'ncbPercent', 'netPremium', 'gst', 'totalPremium', 'customerPayMode'];
const REFERRAL_FIELDS: (keyof NewPolicy)[] = ['isReferral', 'referralPartnerId', 'referralPartnerName', 'referralCommission', 'referralGiven', 'referralMode', 'referralReference', 'referralPaidOn'];
const pick = (o: object, keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => keys.includes(k)));

type Shown = Pick<Ticket, 'quotationComparison' | 'premiumIntimation' | 'newPolicy' | 'cashback' | 'payment' | 'documents' | 'referredById' | 'referredByName' | 'createdById' | 'internalNotes' | 'activityLog'>;

/** A work item as its partner sees it: without Askus's own commission and margin, the staff's notes, the log of who changed what, and the cashback. */
export function forPartner<T extends Shown>(t: T, user: AuthUser): T {
  if (!isPartnerOnly(user)) return t;
  const quotes = t.quotationComparison as { quoteDate?: string; ccGvw?: string; rows?: object[] } | null;
  const { cashbackAmount: _cashback, receipts: _receipts, ...payment } = t.payment ?? {};
  return {
    ...t,
    quotationComparison: quotes ? { quoteDate: quotes.quoteDate, ccGvw: quotes.ccGvw, rows: (quotes.rows ?? []).map((r) => pick(r, QUOTE_FIELDS)) } : quotes,
    premiumIntimation: null,
    newPolicy: t.newPolicy ? pick(t.newPolicy, [...POLICY_FIELDS, ...(referrerOf(t)?.id === user.id ? REFERRAL_FIELDS : [])]) : t.newPolicy,
    cashback: null,
    // Notes they wrote themselves when raising it; on one that staff raised for their customer, the notes are the staff's.
    internalNotes: t.createdById === user.id ? t.internalNotes : null,
    activityLog: [],
    payment,
    documents: (t.documents ?? []).filter(partnerMaySee),
  };
}
