import { promises as fs } from 'fs';
import { basename, join } from 'path';
import { InternalServerErrorException, BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { Brackets, EntityManager, Repository, In, LessThan } from 'typeorm';
import { AuthUser } from '../common/access';
import { EXCEL_EXT } from '../common/excel';
import { User } from '../identity/identity.entities';
import { CounterService } from './counter.service';
import { IActivityLog, SolutionsCustomer, SolutionsVehicle, TICKET_STATUSES, Ticket, TicketStatus, ITicketDocument, ITicketPayment } from './solutions.entities';
import { InsuranceDetails, InsuranceNominee } from './insurance-details.entities';
import { parseInsuranceDetails, type InsuranceDetailsDto } from './insurance-details.dto';
import { LoanDetails } from './loan-details.entities';
import { parseLoanDetails, type LoanDetailsDto } from './loan-details.dto';
import { CREDIT_CARD_TYPES, parseCreditCardDetails } from './credit-card.dto';
import { ActivityService } from '../activity/activity.service';
import { StorageService } from '../storage/storage.service';
import { TicketAccessService, isAdminOrSuper, type TicketScope } from './ticket-access.service';
import { TicketComment, TicketHistory } from './ticketing.entities';
import { referrerOf } from './referral-commissions';
import { computePremiumIntimationTotals, renderPremiumIntimationPdf, type PremiumIntimationData } from './premium-intimation';
import { addReceipt, isSettled, paymentBalance, paymentProblem, receiptsOf, withReceipts } from './payment-balance';
import { addonProblem, hasDuplicateQuote, isPaymentLink, renderQuotationPdf, marginProblem, withQuoteCalculations, type QuotationComparisonData } from './quotation-comparison';
import { customerQuotation, gatewayConfigured, makeQuoteToken, readQuoteToken, upiPayee, webOrigin } from './quotation-link';
import { Cashback, CashbackDto, cashbackText, requireCashback } from './cashback';
import { addFollowUpToCalendar, removeRenewalFromCalendar, addRenewalStartToCalendar, addRenewalToCalendar, requireRenewalDate, todayIst } from './renewal-calendar';
import { previousExpiryOf } from './policy-expiry';
import { assertPolicyDetails, assertWithinCommission, cashbackFromNewPolicy, changedDetails, missingNewPolicy, missingRepayment, parseNewPolicy, withReferral, type NewPolicy } from './new-policy';
import { lockInsuranceVehicles, plainVehicleNo, repeatCutoff, REPEAT_AFTER_MONTHS, type VehicleIdentity } from './insurance-duplicates';
import { policiesOfVehicle, policySummary, requestsOfPolicy, resolvePolicyLink } from './policy-links';
import { completedCutoff, hidesOldCompleted } from './daily-activity';
import { forPartner, isPartnerOnly, partnerBody, partnerMayAttach, partnerMaySee } from './partner-tickets';
import { renderQuotationSheet } from './quotation-sheet';
import { describeAmount, diffNamedAmounts, rupees, type AmountChange } from '../activity/amount-log';
import { intimationAmounts, quoteAmounts, SENT_VIA, SENT_WHAT, ticketAmounts, type SentVia, type SentWhat } from './ticket-amounts';
import { clashText, isPlain, mergeFields, sameValue, stable, type Clash } from './edit-merge';
import { Role } from '../common/roles';

// Fields a client may set; id, ticketNumber, documents, history and timestamps are server-owned.
const WRITABLE_FIELDS = [
  'title', 'status', 'priority', 'ticketType', 'assignedToId', 'assignedToName', 'referredById', 'dueDate', 'internalNotes',
  'customerName', 'customerMobile', 'vehicleRegNo', 'vehicleName', 'policy', 'newPolicy', 'payment',
  'paymentTicketData', 'officeTicketData', 'otherTicketData', 'o2TaxiTicketData',
  'dailyActivityTicketData', 'supportTicketData', 'generalTicketData', 'loanTicketData', 'newInsuranceTicketData',
  'creditCardTicketData',
] as const;

function pickWritable(body: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const key of WRITABLE_FIELDS) if (body[key] !== undefined) out[key] = body[key];
  return out;
}

/** Stand-in policy for tickets that are not about insurance (General, Support, Daily Activity, ...). */
const EMPTY_POLICY = {
  insurer: '', policyType: 'Comprehensive' as const, netPremium: 0, gst: 0, totalPremium: 0, ncbPercent: 0,
  startDate: '', expiryDate: '', insuranceStatus: 'NewPolicy' as const,
};

const FILE_TYPES: Record<string, string> = {
  'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp',
  'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  ...EXCEL_EXT,
};

/** Documents a customer may be sent a link to, and how long that link works (7 days is the most R2 allows). */
const CUSTOMER_SHAREABLE: ITicketDocument['type'][] = ['QuotationCustomer', 'PremiumIntimationCustomer', 'PolicyCopy'];
const CUSTOMER_LINK_DAYS = 7;
const PDF_LINK_DAYS = 30;
const DRAFT_TTL_MS = 48 * 60 * 60_000;
/** Set on a draft being finalized, besides the fields a form writes; never worth a line in the history timeline. */
const SILENT_FIELDS = new Set(['isDraft', 'draftExpiresAt', 'draftFormData', 'customerId', 'vehicleId']);

/** Office work earns nothing, so there is no cashback to state when it is closed. */
const NO_CASHBACK_TYPES = ['General', 'DailyActivity'];

function validatePaymentCollection(payment: unknown) {
  if (payment && typeof payment === 'object' && 'collected' in payment && typeof payment.collected !== 'boolean') {
    throw new BadRequestException('Payment collected must be a checkbox value (true or false).');
  }
  const p = (payment ?? {}) as Record<string, unknown>;
  for (const [key, label] of [['amount', 'Total amount'], ['collectedAmount', 'Collected amount'], ['cashbackAmount', 'Cashback amount']] as const) {
    const v = p[key];
    if (v !== undefined && (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100_000_000)) {
      throw new BadRequestException(`${label} is not valid.`);
    }
  }
}

/**
 * For insurance the "Payment collected" tick is the record of the payment: it marks it Paid, by the method in the New
 * Policy Details. Taking the tick away undoes that, except for money that came in with a transaction ID.
 */
function followCollected(payment: ITicketPayment, newPolicy: NewPolicy | null | undefined): ITicketPayment {
  if (payment.collected && payment.paymentStatus !== 'Paid') {
    return { ...payment, paymentStatus: 'Paid', paymentMode: newPolicy?.customerPayMode ?? payment.paymentMode, paidAt: new Date().toISOString() };
  }
  if (payment.collected === false && payment.paymentStatus === 'Paid' && !payment.transactionId) {
    return { ...payment, paymentStatus: 'Pending', paidAt: undefined };
  }
  return payment;
}

const PROOFS = ['PolicyCopy', 'PaymentProof', 'CashbackProof', 'CommissionProof'];
const REOPEN_CLOSED = 'This work item is closed. An Admin has to reopen it before anything can be changed.';
const REOPEN_LOST = 'This work item is marked Lost. Reopen it with a reason before changing anything.';
const lockedText = (t: Pick<Ticket, 'status'>) => (t.status === 'Lost' ? REOPEN_LOST : REOPEN_CLOSED);
/** A daily activity keeps its own rules: marking it "not completed" is part of the day's work. */
const isLocked = (t: Pick<Ticket, 'status' | 'ticketType'>) => (t.status === 'Closed' && t.ticketType !== 'DailyActivity') || t.status === 'Lost';

/** Why this cannot be marked Lost: a customer who has paid, or whose policy is issued, did go ahead. */
function lostProblem(ticketType: string, payment: ITicketPayment | null | undefined, policy: NewPolicy | null | undefined): string | null {
  if (NO_CASHBACK_TYPES.includes(ticketType)) return 'Only work for a customer can be marked Lost.';
  const got = Number(payment?.collectedAmount ?? 0);
  if (got > 0 || payment?.paymentStatus === 'Paid') return `${got > 0 ? `${rupees(got)} has` : 'Money has'} been received from this customer. Return it and cancel its entry before marking this Lost.`;
  if (policy?.policyNumber || policy?.paidByStaff) return 'A policy has already been bought for this customer, so this cannot be marked Lost.';
  return null;
}

function assertCanClose(status: unknown, user: AuthUser) {
  if (status === 'Closed' && !isAdminOrSuper(user)) {
    throw new ForbiddenException('Only an Admin or Super Admin can close a work item.');
  }
}
/** The first day of a policy term that ends on `expiry`. */
const startOfTerm = (expiry: string, years: number) => {
  const d = new Date(`${expiry}T00:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() - years);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};
const SELF_ASSIGNED_TYPES = ['DailyActivity', 'General', 'Support'];
/** For these, whoever creates the work item may choose any staff member to do it. */
const OPEN_ASSIGN_TYPES = ['General', 'Support'];

/** Which status a ticket may move to from each status. Reopened is for a ticket closed or resolved in error. */
export const STATUS_FLOW: Record<TicketStatus, TicketStatus[]> = {
  Open: ['InProgress', 'AwaitingResponse', 'Resolved', 'Closed', 'Lost'],
  InProgress: ['Open', 'AwaitingResponse', 'Resolved', 'Closed', 'Lost'],
  AwaitingResponse: ['InProgress', 'Resolved', 'Closed', 'Lost'],
  Resolved: ['InProgress', 'Closed', 'Reopened'],
  Closed: ['Reopened'],
  Reopened: ['InProgress', 'AwaitingResponse', 'Resolved', 'Closed', 'Lost'],
  Lost: ['Reopened'],
};

export const logEntry = (action: string, by: string, note?: string): IActivityLog => ({
  id: randomUUID(),
  action,
  note,
  performedByName: by || 'System',
  createdAt: new Date().toISOString(),
});

const plainText = (v: unknown) => String(v ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
const asText = (v: unknown): string | null => {
  if (v === null || v === undefined || v === '') return null;
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return s.length > 2000 ? `${s.slice(0, 1997)}...` : s;
};
/** History rows of an amount are named this way, then by what the amount is. */
const AMOUNT_ROW = 'amount:';
const amountRow = (c: AmountChange) => ({ fieldChanged: `${AMOUNT_ROW}${c.field}`, oldValue: c.from, newValue: c.to });
/** Kept to the work item's own (admin-only) history, not the wider activity feed. */
const HISTORY_ONLY = /margin|income/i;
const dateText = (v: unknown) => { const d = v ? new Date(v as string) : null; return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null; };

@Injectable()
export class TicketsService {
  constructor(
    @InjectRepository(Ticket) private readonly tickets: Repository<Ticket>,
    @InjectRepository(TicketHistory) private readonly history: Repository<TicketHistory>,
    @InjectRepository(TicketComment) private readonly comments: Repository<TicketComment>,
    @InjectRepository(SolutionsCustomer) private readonly customers: Repository<SolutionsCustomer>,
    @InjectRepository(SolutionsVehicle) private readonly vehicles: Repository<SolutionsVehicle>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly counter: CounterService,
    private readonly access: TicketAccessService,
    private readonly activity: ActivityService,
    private readonly storage: StorageService,
  ) {
    // Drafts nobody came back to within 48h are removed automatically; no job framework needed for one sweep.
    setInterval(() => void this.sweepExpiredDrafts(), 60 * 60_000).unref();
  }

  private async sweepExpiredDrafts() {
    try { await this.tickets.delete({ isDraft: true, draftExpiresAt: LessThan(new Date()) }); }
    catch { /* tried again next hour */ }
  }

  /** The assignee must be an active staff account; their name always comes from that account, never from the client. */
  /** Work items are handed to an Employee or an Admin: never to an Askus Partner or the Super Admin. */
  private async assertWorkAssignee(id?: string | null) {
    if (!id) return;
    const u = await this.users.findOneBy({ id });
    const ok = !!u && !u.roles.includes(Role.SuperAdmin) && (u.roles.includes(Role.Admin) || u.roles.includes(Role.Employee));
    if (!ok) throw new BadRequestException('Work can be assigned to an Employee or an Admin only.');
  }

  private async resolveAssignee(fields: Record<string, any>, user: AuthUser) {
    delete fields.assignedToName;
    if (fields.assignedToId === undefined) return;
    const who = await this.activity.assignee(user, fields.assignedToId || null, null);
    await this.assertWorkAssignee(who?.id);
    fields.assignedToId = who?.id ?? null;
    fields.assignedToName = who?.name ?? null;
  }

  /** The referral must be a registered, active Askus Partner (Agent) account; the name comes from that account. */
  private async resolveReferral(fields: Record<string, any>) {
    delete fields.referredByName;
    if (fields.referredById === undefined) return;
    if (!fields.referredById) { fields.referredById = null; fields.referredByName = null; return; }
    const u = await this.users.findOneBy({ id: String(fields.referredById) });
    if (!u?.isActive || !u.roles.includes(Role.Agent)) throw new BadRequestException('Choose a registered Askus Partner for the referral.');
    fields.referredById = u.id;
    fields.referredByName = u.fullName ?? u.email ?? u.mobile ?? u.id;
  }

  format(t: Ticket) {
    // Only insurance tickets carry a policy. Everything else gets an empty one so no screen has to special-case null.
    return { ...t, policy: t.policy ?? EMPTY_POLICY, documents: t.documents ?? [], activityLog: t.activityLog ?? [] };
  }

  async findAll(user: AuthUser, query: {
    search?: string; status?: string; priority?: string; insurer?: string;
    ticketType?: string; excludeType?: string; assignedToId?: string; createdById?: string; page?: string; pageSize?: string; drafts?: string; activityDate?: string; hideClosed?: string;
  }) {
    const page = Math.max(1, parseInt(query.page || '1', 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(query.pageSize || '20', 10) || 20));

    const qb = this.tickets.createQueryBuilder('t');
    const scope = await this.access.scopeFor(user);
    // Drafts are personal scratch work: only their own, never mixed into the normal work item list.
    if (query.drafts === 'true') {
      qb.andWhere('t.isDraft = true').andWhere('t.createdById = :me', { me: user.id })
        .andWhere('(t.draftExpiresAt IS NULL OR t.draftExpiresAt > :now)', { now: new Date() });
    } else {
      this.access.restrictToView(qb, 't', scope);
      qb.andWhere('t.isDraft = false');
    }
    if (query.status) qb.andWhere('t.status = :status', { status: query.status });
    if (query.priority) qb.andWhere('t.priority = :priority', { priority: query.priority });
    if (query.ticketType) qb.andWhere('t.ticketType = :ticketType', { ticketType: query.ticketType });
    if (query.excludeType) qb.andWhere('t.ticketType != :excludeType', { excludeType: query.excludeType });
    if (query.assignedToId) qb.andWhere('t.assignedToId = :assignee', { assignee: query.assignedToId });
    if (query.createdById) qb.andWhere('t.createdById = :creator', { creator: query.createdById });
    if (query.insurer) qb.andWhere(`t.policy ->> 'insurer' = :insurer`, { insurer: query.insurer });
    if (query.search) {
      // A vehicle number is found however it is typed: "TN 09 AB 1234", "tn-09-ab-1234" or "TN09AB1234".
      const typed = query.search.replace(/[^A-Za-z0-9]/g, '');
      const plate = /\d/.test(typed) ? typed : '';
      // Daily activities are found by what was done: the task title, its description and the notes.
      qb.andWhere(
        `(t.customerName ILIKE :search OR t.vehicleRegNo ILIKE :search OR t.ticketNumber ILIKE :search OR t.title ILIKE :search
          OR t.internalNotes ILIKE :search OR t.dailyActivityTicketData ->> 'taskTitle' ILIKE :search
          OR t.dailyActivityTicketData ->> 'taskDescription' ILIKE :search OR t.dailyActivityTicketData ->> 'managerNotes' ILIKE :search
          OR t.dailyActivityTicketData ->> 'blockers' ILIKE :search
          OR (:plate <> '' AND REGEXP_REPLACE(t.vehicleRegNo, '[^A-Za-z0-9]', '', 'g') ILIKE :plateLike))`,
        { search: `%${query.search}%`, plate, plateLike: `%${plate}%` },
      );
    }
    if (query.activityDate) qb.andWhere(`t.dailyActivityTicketData ->> 'activityDate' = :activityDate`, { activityDate: query.activityDate });
    // The work item list leaves closed work out until someone looks for it. Daily activities have their own rule, below.
    if (query.hideClosed === 'true' && !query.search && !query.status && query.drafts !== 'true') {
      qb.andWhere(`(t.status <> 'Closed' OR t.ticketType = 'DailyActivity')`);
    }
    // Every Sunday the previous weeks' completed daily activities leave the list (searching or filtering brings them back).
    if (hidesOldCompleted(query)) {
      qb.andWhere(`(t.status <> 'Closed' OR t.closedAt IS NULL OR t.closedAt >= :weekStart)`, { weekStart: completedCutoff() });
    }
    qb.orderBy('t.createdAt', 'DESC').skip((page - 1) * pageSize).take(pageSize);

    const [data, total] = await qb.getManyAndCount();
    const withNames = await this.withCreatedByName(data.map((t) => ({ ...forPartner(this.format(t), user), canEdit: this.canEdit(t, scope, user) })));
    return { data: await this.withVehicleType(withNames), total, page, pageSize };
  }

  /** Lets the list say which vehicle each insurance item is for. */
  private async withVehicleType<T extends { id: string; ticketType: string }>(items: T[]) {
    const ids = items.filter((t) => t.ticketType === 'Insurance').map((t) => t.id);
    if (!ids.length) return items;
    const rows = await this.tickets.manager.getRepository(InsuranceDetails).find({ where: { ticketId: In(ids) }, select: { ticketId: true, vehicleType: true } });
    const types = new Map(rows.map((r) => [r.ticketId, r.vehicleType]));
    return items.map((t) => ({ ...t, vehicleType: types.get(t.id) ?? null }));
  }

  /** Lets the list say who created each work item (null for customer-raised and pre-existing tickets). */
  private async withCreatedByName<T extends { createdById: string | null }>(items: T[]) {
    const ids = [...new Set(items.map((t) => t.createdById).filter((id): id is string => !!id))];
    const names = ids.length
      ? new Map((await this.users.find({ where: { id: In(ids) }, select: { id: true, fullName: true, email: true, mobile: true } }))
          .map((u) => [u.id, u.fullName ?? u.email ?? u.mobile ?? u.id]))
      : new Map<string, string>();
    return items.map((t) => ({ ...t, createdByName: t.createdById ? names.get(t.createdById) ?? null : null }));
  }

  /** Full detail: the ticket plus one chronological log built from the old log, the change history and the comments. */
  async findOne(id: string, user: AuthUser) {
    const { ticket, scope } = await this.loadForView(id, user);
    const insuranceDetails = ticket.ticketType === 'Insurance' ? await this.insuranceDetailsOf(id) : null;
    const loanDetails = ticket.ticketType === 'Loans' ? await this.tickets.manager.getRepository(LoanDetails).findOne({ where: { ticketId: id } }) : null;
    const [rows, notes] = await Promise.all([
      this.history.find({ where: { ticketId: id }, order: { changedAt: 'ASC' } }),
      this.comments.find({ where: { ticketId: id }, order: { createdAt: 'ASC' } }),
    ]);
    const timeline: IActivityLog[] = [
      ...(ticket.activityLog ?? []),
      ...rows.map((h) => ({ id: h.id, action: this.describe(h), performedByName: h.changedByName, createdAt: h.changedAt.toISOString(), ...(h.fieldChanged.startsWith(AMOUNT_ROW) || h.fieldChanged === 'sent' ? { amount: true } : {}) })),
      ...notes.map((c) => ({ id: c.id, action: 'added a comment', note: c.body, performedByName: c.userName, createdAt: c.createdAt.toISOString() })),
    ].map((e) => (e.action !== 'added a comment' && e.action?.includes('₹') ? { ...e, amount: true } : e)).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    // Finished before the old expiry was kept: it is still in the history.
    if (ticket.policy && !ticket.policy.previousExpiryDate && ['Resolved', 'Closed'].includes(ticket.status)) {
      const read = (v: string | null) => { try { return (JSON.parse(v ?? '') as { expiryDate?: string }).expiryDate; } catch { return undefined; } };
      const swapped = rows.filter((h) => h.fieldChanged === 'policy' && read(h.newValue) === ticket.policy!.expiryDate && read(h.oldValue) && read(h.oldValue) !== read(h.newValue)).at(-1);
      if (swapped) ticket.policy = { ...ticket.policy, previousExpiryDate: read(swapped.oldValue) };
    }
    // The full activity log (who changed what, and when) is for admins; everyone else sees only the comments.
    const admin = isAdminOrSuper(user);
    const links = await this.linksOf(ticket, scope);
    // Staff wrote these for each other: a partner sees only their own on a work item that staff raised for their customer.
    const theirs = isPartnerOnly(user) && ticket.createdById !== user.id;
    const shown = theirs ? notes.filter((c) => c.userId === user.id) : notes;
    return {
      ...forPartner(this.format(ticket), user), canEdit: this.canEdit(ticket, scope, user), insuranceDetails, loanDetails, ...links,
      activityLog: admin ? timeline : timeline.filter((e) => e.action === 'added a comment' && (!theirs || shown.some((c) => c.id === e.id))),
      history: admin ? rows : [],
      comments: shown,
    };
  }

  /** Once created, a partner's work item is worked on by staff: the partner follows it, comments and adds files. */
  private canEdit(t: Ticket, scope: TicketScope, user: AuthUser) {
    return this.access.canAccess(t, scope) && (!isPartnerOnly(user) || t.isDraft);
  }

  /** Both ends of the link: the policy a support item is about, or everything raised on an insurance item's vehicle. */
  private async linksOf(ticket: Ticket, scope: TicketScope) {
    if (ticket.ticketType === 'Insurance') {
      const requests = await requestsOfPolicy(this.tickets.manager, ticket);
      const others = [...new Set(requests.map((r) => r.linkedTicketId!).filter((id) => id !== ticket.id))];
      const numbers = new Map(others.length
        ? (await this.tickets.find({ where: { id: In(others) }, select: { id: true, ticketNumber: true } })).map((t) => [t.id, t.ticketNumber]) : []);
      return {
        linkedRequests: requests.map((r) => {
          const canOpen = this.access.canView(r, scope);
          return {
            id: r.id, ticketNumber: r.ticketNumber, status: r.status, createdAt: r.createdAt, assignedToName: r.assignedToName,
            category: r.supportTicketData?.issueCategory ?? null, summary: canOpen ? r.supportTicketData?.issueSummary ?? null : null, canOpen,
            // Raised on another year's policy of the same vehicle.
            otherPolicy: numbers.get(r.linkedTicketId!) ?? null,
          };
        }),
      };
    }
    if (!ticket.linkedTicketId) return {};
    const policy = await this.tickets.findOne({ where: { id: ticket.linkedTicketId } });
    return { linkedPolicy: policy ? { ...policySummary(policy), canOpen: this.access.canView(policy, scope) } : null };
  }

  async policyLookup(regNo: string, user: AuthUser) {
    const scope = await this.access.scopeFor(user);
    return (await policiesOfVehicle(this.tickets.manager, regNo)).map((t) => ({ ...policySummary(t), canOpen: this.access.canView(t, scope) }));
  }

  private async insuranceDetailsOf(ticketId: string) {
    const m = this.tickets.manager;
    const details = await m.getRepository(InsuranceDetails).findOne({ where: { ticketId } });
    if (!details) return null;
    const nominee = await m.getRepository(InsuranceNominee).findOne({ where: { ticketId } });
    return { ...details, nominee: nominee ? { fullName: nominee.fullName, relationship: nominee.relationship, age: nominee.age } : null };
  }

  /** Writes both rows (insert or replace) inside the caller's transaction. */
  private async saveInsuranceDetails(m: EntityManager, ticketId: string, dto: InsuranceDetailsDto) {
    const { nominee, ...d } = dto;
    await m.getRepository(InsuranceDetails).save({
      ticketId,
      vehicleType: d.vehicleType, accidentCovers: d.accidentCovers ?? [], planDurationYears: d.planDurationYears ?? null,
      voluntaryDeductible: d.voluntaryDeductible ?? null, discountPercent: d.discountPercent ?? null,
      accessoryCovers: d.accessoryCovers ?? [], vehicleUsage: d.vehicleUsage ?? null, variant: d.variant || null,
      registrationDate: d.registrationDate ?? null, manufactureMonth: d.manufactureMonth ?? null, tpExpiryDate: d.tpExpiryDate ?? null,
      claimMade: d.claimMade ?? null, ownerType: d.ownerType ?? null, ownershipTransfer: d.ownershipTransfer ?? null,
      previousOwnerName: d.ownershipTransfer ? d.previousOwnerName?.trim() || null : null,
      previousOwnerAddress: d.ownershipTransfer ? d.previousOwnerAddress?.trim() || null : null,
      previousOwnerCity: d.ownershipTransfer ? d.previousOwnerCity?.trim() || null : null,
      previousOwnerPincode: d.ownershipTransfer ? d.previousOwnerPincode || null : null,
      previousOwnerPhone: d.ownershipTransfer ? d.previousOwnerPhone || null : null,
      vehicleYear: d.vehicleYear ?? null, fuelType: d.fuelType ?? null, vehicleColour: d.vehicleColour || null,
      chassisNumber: d.chassisNumber?.toUpperCase() || null, engineNumber: d.engineNumber?.toUpperCase() || null, ownerAddress: d.ownerAddress || null,
      ownerCity: d.ownerCity || null, ownerPincode: d.ownerPincode || null, kycStatus: d.kycStatus ?? null,
      newCoverType: d.newCoverType, newIdv: d.newCoverType === 'Third Party' ? null : d.newIdv!,
      preferredInsurers: d.preferredInsurers ?? [], addOns: d.addOns ?? [],
    });
    if (nominee) await m.getRepository(InsuranceNominee).save({ ticketId, fullName: nominee.fullName.trim(), relationship: nominee.relationship, age: nominee.age });
    else await m.getRepository(InsuranceNominee).delete({ ticketId });
  }

  /** Insert or replace, inside the caller's transaction. Fields left empty are cleared. */
  private async saveLoanDetails(m: EntityManager, ticketId: string, d: LoanDetailsDto) {
    await m.getRepository(LoanDetails).save({
      ticketId,
      loanType: d.loanType, amount: d.amount, tenureMonths: d.tenureMonths, purpose: d.purpose || null, existingEmi: d.existingEmi ?? null, lender: d.lender || null,
      dateOfBirth: d.dateOfBirth, gender: d.gender ?? null, panNumber: d.panNumber, email: d.email || null,
      address: d.address, city: d.city, state: d.state, pincode: d.pincode,
      employmentType: d.employmentType, employerName: d.employerName || null, designation: d.designation || null,
      workExperienceYears: d.workExperienceYears ?? null, monthlyIncome: d.monthlyIncome, salaryPaymentMode: d.salaryPaymentMode ?? null, salaryBank: d.salaryBank || null,
    });
  }

  private describe(h: TicketHistory) {
    if (h.fieldChanged.startsWith(AMOUNT_ROW)) return describeAmount({ field: h.fieldChanged.slice(AMOUNT_ROW.length), from: h.oldValue, to: h.newValue });
    // Whole forms are kept as raw data; the amounts in them have their own lines.
    if ([h.oldValue, h.newValue].some((x) => x && /^[{[]/.test(x))) return `updated ${h.fieldChanged}`;
    const v = (x: string | null) => (x === null ? 'empty' : `"${x.length > 80 ? `${x.slice(0, 77)}...` : x}"`);
    switch (h.fieldChanged) {
      case 'created': return 'created this ticket';
      case 'deleted': return 'deleted this ticket';
      case 'status': return `changed status from ${h.oldValue ?? 'none'} to ${h.newValue}`;
      case 'assignedToName': return `reassigned from ${h.oldValue ?? 'nobody'} to ${h.newValue ?? 'nobody'}`;
      case 'document': return h.newValue ? `uploaded ${h.newValue}` : `removed ${h.oldValue}`;
      case 'sent': return h.newValue ?? 'sent to the customer';
      case 'collected amount': return `changed Collected amount from ${rupees(Number(h.oldValue ?? 0))} to ${rupees(Number(h.newValue ?? 0))}`;
      case 'payment': return `updated payment: ${h.newValue}`;
      default: return `changed ${h.fieldChanged} from ${v(h.oldValue)} to ${v(h.newValue)}`;
    }
  }

  /** Looks up (or creates) the customer and vehicle a work item's form refers to. Work items such as Daily
   *  Activity have no customer, so none is recorded for them. */
  private async resolveCustomerAndVehicle(body: Record<string, any>) {
    let customer = body.customerMobile
      ? await this.customers.findOne({ where: { mobile: body.customerMobile } })
      : null;
    if (!customer && body.customerMobile) {
      customer = await this.customers.save(
        this.customers.create({
          name: body.customerName || 'Unknown',
          mobile: body.customerMobile || '',
          email: body.customerEmail || null,
        }),
      );
    }

    const regNo = String(body.vehicleRegNo || '').toUpperCase();
    let vehicle = regNo ? await this.vehicles.findOne({ where: { registrationNo: regNo } }) : null;
    if (!vehicle && regNo && customer) {
      const [make, ...rest] = String(body.vehicleName || 'Unknown').split(' ');
      vehicle = await this.vehicles.save(
        this.vehicles.create({
          registrationNo: regNo,
          make: make || 'Unknown',
          vehicleModel: rest.join(' ') || 'Unknown',
          year: body.vehicleYear || new Date().getFullYear(),
          fuelType: body.vehicleFuelType || 'Petrol',
          customerId: customer.id,
        }),
      );
    }
    return { customer, vehicle };
  }

  /** A draft is not validated or linked to a customer/vehicle yet: it is just the raw form, kept as-is
   *  until the person finishes it, and removed automatically 48h after it was first saved. */
  private async createDraft(body: Record<string, any>, user: AuthUser) {
    const ticketNumber = await this.counter.nextTicketNumber();
    const saved = await this.tickets.save(this.tickets.create({
      ticketNumber,
      title: body.title || `${body.ticketType ?? 'Work item'} draft`,
      ticketType: body.ticketType ?? 'Insurance',
      customerName: '', customerMobile: '',
      isDraft: true,
      draftExpiresAt: new Date(Date.now() + DRAFT_TTL_MS),
      draftFormData: body.draftFormData ?? {},
      createdById: user.id,
    }));
    return this.format(saved);
  }

/**
   * The newest insurance work item (not a draft, whatever its status) on this vehicle, chassis or engine number, if any;
   * `recent` when it is too new for another one. Spaces, dashes and case are ignored, so "TN 01 AB 1234" and "tn01ab1234" are the same vehicle.
   */
  private async findVehicleConflict({ regNo, chassis, engine, exceptTicketId }: VehicleIdentity, m: EntityManager = this.tickets.manager) {
    const norm = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const reg = norm(regNo), ch = norm(chassis), en = norm(engine);
    if (!reg && !ch && !en) return null;
    const clean = plainVehicleNo;
    const qb = m.getRepository(Ticket).createQueryBuilder('t')
      .leftJoin(InsuranceDetails, 'd', 'd.ticket_id = t.id')
      .select('t.id', 'id')
      .addSelect('t.ticket_number', 'ticketNumber')
      .addSelect('t.created_by_id', 'createdById')
      .addSelect('t.created_at', 'createdAt')
      .addSelect(clean('t.vehicle_reg_no'), 'reg')
      .addSelect(clean('d.chassis_number'), 'chassis')
      .addSelect(clean('d.engine_number'), 'engine')
      .where('t.ticket_type = :type', { type: 'Insurance' })
      .andWhere('t.is_draft = false')
      .andWhere(new Brackets((w) => {
        if (reg) w.orWhere(`${clean('t.vehicle_reg_no')} = :reg`, { reg });
        if (ch) w.orWhere(`${clean('d.chassis_number')} = :ch`, { ch });
        if (en) w.orWhere(`${clean('d.engine_number')} = :en`, { en });
      }));
    if (exceptTicketId) qb.andWhere('t.id <> :exceptTicketId', { exceptTicketId });
    const hit = await qb.orderBy('t.created_at', 'DESC').limit(1).getRawOne<{ id: string; ticketNumber: string; createdById: string | null; createdAt: Date; reg: string; chassis: string; engine: string }>();
    if (!hit) return null;
    const same = [
      reg && hit.reg === reg ? 'vehicle number' : null,
      ch && hit.chassis === ch ? 'chassis number' : null,
      en && hit.engine === en ? 'engine number' : null,
    ].filter(Boolean).join(', ');
    return { ticketId: hit.id, ticketNumber: hit.ticketNumber, createdById: hit.createdById, recent: new Date(hit.createdAt) > repeatCutoff(), same };
  }

  /**
   * One vehicle gets one insurance work item in nine months: creating (or editing into) a second one with the same vehicle
   * number, chassis number or engine number is refused, open or closed. Drafts and deleted work items do not count, and an
   * older one can be followed by a new one (next year's renewal).
   */
  private async assertVehicleNotTaken(identity: VehicleIdentity, user: AuthUser, m: EntityManager = this.tickets.manager) {
    const hit = await this.findVehicleConflict(identity, m);
    if (!hit?.recent) return;
    if (hit.createdById !== user.id && isPartnerOnly(user)) throw new ConflictException('An insurance work item already exists for this vehicle. Please contact the Askus team.');
    throw new ConflictException(`An insurance work item already exists for this vehicle from the last ${REPEAT_AFTER_MONTHS} months (${hit.ticketNumber}, same ${hit.same}). Open that work item instead of creating a new one.`);
  }

  /**
   * For the New Work Item form: the newest insurance work item on this vehicle number, whoever created it. A recent one is
   * opened instead of creating another; an older one fills in the new form. Staff get its main details. An Askus Partner gets
   * them only for one they created or referred, otherwise just that there is a recent one.
   */
  async findVehicleTicket(regNo: string, user: AuthUser) {
    const hit = await this.findVehicleConflict({ regNo });
    const ticket = hit && await this.tickets.findOneBy({ id: hit.ticketId });
    if (!ticket) return null;
    const scope = await this.access.scopeFor(user);
    if (isPartnerOnly(user) && !this.access.canAccess(ticket, scope)) return hit!.recent ? { exists: true, recent: true } : null;
    const [t] = await this.withCreatedByName([ticket]);
    return {
      exists: true, recent: hit!.recent, ticketId: t.id, ticketNumber: t.ticketNumber, status: t.status, customerName: t.customerName, vehicleName: t.vehicleName,
      createdByName: t.createdByName, assignedToName: t.assignedToName, createdAt: t.createdAt,
      canOpen: this.access.canView(ticket, scope),
    };
  }

  async create(body: Record<string, any>, user: AuthUser) {
    assertCanClose(body.status, user);
    if (isPartnerOnly(user)) body = partnerBody(body, user);
    if (body.isDraft) return this.createDraft(body, user);
    validatePaymentCollection(body.payment);
    if (body.payment) body = { ...body, payment: { ...body.payment, receipts: undefined } };
    const loan = body.loanDetails && body.ticketType === 'Loans' ? parseLoanDetails(body.loanDetails) : null;
    // Checked before anything is written, so a bad value leaves no half-created work item behind.
    const insurance = body.insuranceDetails && body.ticketType === 'Insurance' ? parseInsuranceDetails(body.insuranceDetails) : null;
    const card = CREDIT_CARD_TYPES.includes(body.ticketType) ? parseCreditCardDetails(body.creditCardTicketData) : null;
    const identity: VehicleIdentity | null = body.ticketType === 'Insurance'
      ? { regNo: body.vehicleRegNo, chassis: insurance?.chassisNumber, engine: insurance?.engineNumber } : null;
    if (identity) await this.assertVehicleNotTaken(identity, user);
    const link = body.ticketType === 'Support'
      ? await resolvePolicyLink(this.tickets.manager, { regNo: body.vehicleRegNo, linkedTicketId: body.linkedTicketId, category: body.supportTicketData?.issueCategory }) : null;
    const ticketNumber = await this.counter.nextTicketNumber();
    const { customer, vehicle } = await this.resolveCustomerAndVehicle(body);

    const fields = pickWritable(body) as Record<string, any>;
    if (link) Object.assign(fields, link);
    delete fields.creditCardTicketData;
    if (card) fields.creditCardTicketData = card;
    if (fields.newPolicy != null) {
      fields.newPolicy = parseNewPolicy(fields.newPolicy);
      assertPolicyDetails(fields.newPolicy, null, todayIst(), previousExpiryOf({ status: 'Open', policy: fields.policy ?? null }));
      assertWithinCommission(fields.newPolicy);
      await this.assertPolicyNumberFree(fields.newPolicy, null, null, fields.vehicleRegNo);
    }
    if (fields.status && !TICKET_STATUSES.includes(fields.status)) throw new BadRequestException('Unknown status');
    const unpaid = fields.status === 'Resolved' ? paymentProblem(fields.ticketType, fields.payment, fields.newPolicy, 'Resolved') : null;
    if (unpaid) throw new BadRequestException(unpaid);
    if (fields.status === 'Lost') throw new BadRequestException('Create the work item first, then mark it Lost with the reason.');
    if (fields.status === 'Closed' && !NO_CASHBACK_TYPES.includes(fields.ticketType)) throw new BadRequestException('Create the work item first, then close it with its cashback details.');
    // Only an Admin may hand a ticket to someone else while creating it, except General and Support work.
    if (!isAdminOrSuper(user)) {
      const chosen = OPEN_ASSIGN_TYPES.includes(fields.ticketType) ? fields.assignedToId : undefined;
      delete fields.assignedToId; delete fields.assignedToName;
      if (chosen && chosen !== user.id) {
        // The name comes from the staff account, never from the request.
        const who = await this.activity.staffMember(String(chosen));
        await this.assertWorkAssignee(who.id);
        fields.assignedToId = who.id; fields.assignedToName = who.name;
      } else if (SELF_ASSIGNED_TYPES.includes(fields.ticketType)) {
        // Their own everyday work is recorded in their name, taken from the sign-in and never from the request.
        fields.assignedToId = user.id; fields.assignedToName = user.name;
      }
    }
    else await this.resolveAssignee(fields, user);
    // A partner raising the work item is the one who referred it.
    if (fields.referredById === undefined && user.roles.includes(Role.Agent) && !isAdminOrSuper(user)) fields.referredById = user.id;
    await this.resolveReferral(fields);

    const money = [
      ...Object.entries(fields).flatMap(([k, v]) => ticketAmounts(k, null, v)),
      ...diffNamedAmounts(null, insurance), ...diffNamedAmounts(null, loan, 'Loan: '),
    ];
    const created = await this.tickets.manager.transaction(async (m) => {
      // Checked again with others held back: a double click, or two people saving at once, both pass the check above.
      if (identity) { await lockInsuranceVehicles(m); await this.assertVehicleNotTaken(identity, user, m); }
      const saved = await m.getRepository(Ticket).save(
        m.getRepository(Ticket).create({ customerName: '', customerMobile: '', ...fields, ticketNumber, customerId: customer?.id ?? null, vehicleId: vehicle?.id ?? null, createdById: user.id }),
      );
      await m.getRepository(TicketHistory).save(m.getRepository(TicketHistory).create({
        ticketId: saved.id, changedById: user.id, changedByName: user.name, fieldChanged: 'created', oldValue: null, newValue: ticketNumber,
      }));
      await this.saveAmountRows(m, saved.id, money, user);
      if (insurance) await this.saveInsuranceDetails(m, saved.id, insurance);
      if (loan) await this.saveLoanDetails(m, saved.id, loan);
      return this.format(saved);
    });
    await this.noteAmounts(created as unknown as Ticket, money, user);
    return created;
  }

  /** A policy number belongs to one vehicle. The same vehicle may have it on more than one work item. */
  private async assertPolicyNumberFree(np: NewPolicy | null, before: NewPolicy | null | undefined, ticketId: string | null, regNo: string | null | undefined) {
    const plain = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const number = plain(np?.policyNumber);
    if (!number || number === plain(before?.policyNumber)) return;
    const qb = this.tickets.createQueryBuilder('t').where('t.isDraft = false')
      .andWhere(`${plainVehicleNo(`t.new_policy ->> 'policyNumber'`)} = :number`, { number })
      .andWhere(`${plainVehicleNo('t.vehicle_reg_no')} <> :reg`, { reg: plain(regNo) });
    if (ticketId) qb.andWhere('t.id <> :ticketId', { ticketId });
    const hit = await qb.getOne();
    if (hit) throw new ConflictException(`Policy number ${np!.policyNumber} is already on ${hit.ticketNumber}, for ${hit.vehicleRegNo || 'another vehicle'}. Check it against the policy copy.`);
  }

  /** What someone else changed on the work item since this person opened it: named, so they can choose. */
  private async clash(ticket: Ticket, user: AuthUser, what: string) {
    const last = (await this.history.find({ where: { ticketId: ticket.id }, order: { changedAt: 'DESC' }, take: 20 })).find((h) => h.changedById !== user.id);
    return new ConflictException({ code: 'EDIT_CONFLICT', message: `${last?.changedByName ?? 'Someone'} also changed ${what} while you had this work item open.` });
  }

  /**
   * Keeps what others saved while this person had the form open (`was` is what it was opened with): a detail they did not
   * touch stays as it is now. One that both changed is refused, unless they choose to `overwrite`.
   */
  private async keepOthersEdits(ticket: Ticket, sent: Record<string, any>, user: AuthUser): Promise<Record<string, any>> {
    const { was, seen, overwrite, ...body } = sent;
    const clashes: Clash[] = [];
    for (const [key, base] of Object.entries(was as Record<string, unknown>)) {
      if (body[key] === undefined || key === 'payment') continue;
      const now = key === 'insuranceDetails' ? await this.insuranceDetailsOf(ticket.id)
        : key === 'loanDetails' ? await this.tickets.manager.getRepository(LoanDetails).findOne({ where: { ticketId: ticket.id } })
          : key === 'policy' ? ticket.policy ?? EMPTY_POLICY : (ticket as unknown as Record<string, unknown>)[key];
      if (isPlain(body[key])) {
        const result = mergeFields((now ?? {}) as Record<string, unknown>, (base ?? {}) as Record<string, unknown>, body[key], seen?.[key]);
        body[key] = result.merged;
        clashes.push(...result.clashes);
      } else if (!sameValue(now, base)) {
        // The title is worked out from the other details.
        if (sameValue(body[key], base) || sameValue(body[key], now)) delete body[key];
        else if (key !== 'title') clashes.push({ field: key, now });
      }
    }
    // The referral can also be set on the work item itself, which these details then follow.
    const np = body.newPolicy;
    if (np && 'referredById' in was && !sameValue(was.referredById, ticket.referredById)
      && sameValue(np.isReferral, seen?.newPolicy?.isReferral) && sameValue(np.referralPartnerId, seen?.newPolicy?.referralPartnerId)) {
      np.isReferral = !!ticket.referredById;
      np.referralPartnerId = ticket.referredById ?? undefined;
    }
    if (clashes.length && !overwrite) throw await this.clash(ticket, user, [...new Set(clashes.map(clashText))].join(', '));
    return body;
  }

  /** Two saves at the very same moment: the second would put the first one's details back. Holds the row until this one is done. */
  private async assertUnchanged(m: EntityManager, ticket: Ticket) {
    const row = await m.getRepository(Ticket).findOne({ where: { id: ticket.id }, select: { id: true, updatedAt: true }, lock: { mode: 'pessimistic_write' } });
    if (row?.updatedAt && ticket.updatedAt && new Date(row.updatedAt).getTime() !== new Date(ticket.updatedAt).getTime()) throw new ConflictException('Someone else saved this work item at the same moment, so yours was not saved. Save again.');
  }

  /** Files are added to and taken off the list as it is now, whatever else was saved meanwhile. */
  private async changeDocuments(m: EntityManager, ticket: Ticket, change: (docs: ITicketDocument[]) => ITicketDocument[]) {
    const row = await m.getRepository(Ticket).findOneOrFail({ where: { id: ticket.id }, lock: { mode: 'pessimistic_write' } });
    row.documents = change(row.documents ?? []);
    await m.getRepository(Ticket).save(row);
  }

  /** The reason goes on the work item as a comment, and it becomes Critical. Telling people is EscalationService's part. */
  async escalate(id: string, reason: string, user: AuthUser) {
    const { ticket } = await this.load(id, user);
    if (isPartnerOnly(user)) throw new ForbiddenException('Add a comment to ask the Askus team for help.');
    if (isLocked(ticket)) throw new BadRequestException(lockedText(ticket));
    if (ticket.priority !== 'Critical') await this.update(id, { priority: 'Critical' }, user);
    await this.insertComment(this.tickets.manager, id, `Escalated: ${reason}`, user);
    return ticket;
  }

  /**
   * The single path for every change to a ticket (edit, status move, reassignment, payment): the row is updated and a
   * ticket_history row is written for each field that really changed, in one transaction. Nothing changes silently.
   */
  async update(id: string, body: Record<string, any>, user: AuthUser, unticking = false) {
    const { ticket } = await this.load(id, user);
    if (body.was && !ticket.isDraft) body = await this.keepOthersEdits(ticket, body, user);
    const reopening = body.status !== undefined && !['Resolved', 'Closed', 'Lost'].includes(body.status);
    if (isLocked(ticket)) {
      if (!reopening) throw new BadRequestException(lockedText(ticket));
      if (ticket.status === 'Closed' && !isAdminOrSuper(user)) throw new ForbiddenException('Only an Admin or Super Admin can reopen a closed work item.');
    }
    if (isPartnerOnly(user)) {
      if (!ticket.isDraft) throw new ForbiddenException('The Askus team is working on this. Add a comment to ask for a change.');
      body = partnerBody(body, user, ticket.ticketType);
      body.isDraft = body.isDraft === true;
    }
    if (ticket.status !== 'Closed') assertCanClose(body.status, user);

    // Still a draft being saved as a draft: keep the raw form, nothing else is touched or validated.
    if (body.isDraft === true) {
      const ticketType = body.ticketType ?? ticket.ticketType;
      await this.tickets.update(id, { ticketType, draftFormData: body.draftFormData ?? {} });
      return this.format({ ...ticket, ticketType, draftFormData: body.draftFormData ?? {} });
    }

    const finalizingDraft = ticket.isDraft && body.isDraft === false;
    const { note, insuranceDetails, loanDetails, isDraft: _isDraft, draftFormData: _draftFormData, ...rest } = body;
    const loan = loanDetails && (rest.ticketType ?? ticket.ticketType) === 'Loans' ? parseLoanDetails(loanDetails) : null;
    const insurance = insuranceDetails && (rest.ticketType ?? ticket.ticketType) === 'Insurance' ? parseInsuranceDetails(insuranceDetails) : null;
    const changes = pickWritable(rest) as Record<string, any>;
    validatePaymentCollection(changes.payment);
    if (changes.payment) changes.payment = this.nextPayment(ticket, changes.payment, user, unticking);
    // Finishing a draft or changing the vehicle on an insurance work item must not produce a duplicate either.
    let identity: VehicleIdentity | null = null;
    if ((changes.ticketType ?? ticket.ticketType) === 'Insurance' && (finalizingDraft || insurance || changes.vehicleRegNo !== undefined)) {
      const current = await this.insuranceDetailsOf(ticket.id);
      const wanted = {
        regNo: changes.vehicleRegNo ?? ticket.vehicleRegNo,
        chassis: insurance ? insurance.chassisNumber : current?.chassisNumber,
        engine: insurance ? insurance.engineNumber : current?.engineNumber,
        exceptTicketId: ticket.id,
      };
      // Last year's work item stays editable beside this year's: only a changed vehicle is checked.
      const plain = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      const moved = plain(wanted.regNo) !== plain(ticket.vehicleRegNo) || plain(wanted.chassis) !== plain(current?.chassisNumber) || plain(wanted.engine) !== plain(current?.engineNumber);
      if (finalizingDraft || moved || ticket.ticketType !== 'Insurance') {
        identity = wanted;
        await this.assertVehicleNotTaken(identity, user);
      }
    }
    const type = changes.ticketType ?? ticket.ticketType;
    if (type === 'Support' && (finalizingDraft || changes.supportTicketData !== undefined || changes.vehicleRegNo !== undefined || rest.linkedTicketId !== undefined)) {
      Object.assign(changes, await resolvePolicyLink(this.tickets.manager, {
        regNo: changes.vehicleRegNo ?? ticket.vehicleRegNo, linkedTicketId: rest.linkedTicketId,
        category: (changes.supportTicketData ?? ticket.supportTicketData)?.issueCategory,
      }, ticket));
    } else if (type !== 'Support' && ticket.linkedTicketId) changes.linkedTicketId = null;
    await this.resolveReferral(changes);
    if (changes.newPolicy !== undefined) {
      if ((changes.ticketType ?? ticket.ticketType) === 'Insurance') {
        const np = parseNewPolicy(changes.newPolicy, ticket.newPolicy?.referralCommission);
        assertPolicyDetails(np, ticket.newPolicy, todayIst(), previousExpiryOf({ status: ticket.status, policy: { ...(ticket.policy ?? EMPTY_POLICY), ...(changes.policy ?? {}) } }));
        assertWithinCommission(np, ticket.newPolicy);
        await this.assertPolicyNumberFree(np, ticket.newPolicy, ticket.id, changes.vehicleRegNo ?? ticket.vehicleRegNo);
        // The referral chosen here is the work item's referral: it is checked against the registered partners and kept in step.
        if (np && np.isReferral !== undefined) {
          changes.referredById = np.isReferral ? (np.referralPartnerId ?? ticket.referredById ?? null) : null;
          await this.resolveReferral(changes);
          if (np.isReferral && !changes.referredById) throw new BadRequestException('Choose the Askus Partner who referred this customer.');
          np.referralPartnerId = changes.referredById ?? undefined;
          np.referralPartnerName = changes.referredByName ?? undefined;
        }
        // The payer's name comes from the staff account; one already saved is kept even if that person has since left.
        if (np?.staffPayerId) {
          const before = ticket.newPolicy;
          if (before?.staffPayerId === np.staffPayerId && before.staffPayerName) np.staffPayerName = before.staffPayerName;
          else {
            const u = await this.users.findOneBy({ id: np.staffPayerId });
            if (!u?.isActive || !u.roles.some((r) => [Role.Employee, Role.Admin, Role.SuperAdmin].includes(r))) throw new BadRequestException('Choose the Askus employee who paid.');
            np.staffPayerName = u.fullName ?? u.email ?? u.mobile ?? u.id;
          }
        }
        changes.newPolicy = np;
      } else delete changes.newPolicy;
    }
    if (ticket.status === 'Resolved' && !reopening && ticket.ticketType === 'Insurance') {
      const locked = changes.newPolicy !== undefined ? changedDetails(ticket.newPolicy, changes.newPolicy) : [];
      if (ticket.referredById && changes.referredById !== undefined && changes.referredById !== ticket.referredById) locked.push('referred by');
      // Whose policy it is, and for which vehicle, is settled too. The mobile number may still be corrected.
      const other = (a: unknown, b: unknown) => b != null && !!a && plainText(a) !== plainText(b);
      if (other(ticket.vehicleRegNo, changes.vehicleRegNo)) locked.push('vehicle number');
      if (other(ticket.customerName, changes.customerName)) locked.push('customer name');
      if (changes.ticketType !== undefined && changes.ticketType !== ticket.ticketType) locked.push('category');
      if (body.renewalDate === undefined && other(ticket.policy?.expiryDate, changes.policy?.expiryDate)) locked.push('policy expiry');
      if (insurance) {
        const d = await this.insuranceDetailsOf(ticket.id);
        if (d?.chassisNumber && plainText(d.chassisNumber) !== plainText(insurance.chassisNumber)) locked.push('chassis number');
        if (d?.engineNumber && plainText(d.engineNumber) !== plainText(insurance.engineNumber)) locked.push('engine number');
      }
      if (locked.length) throw new BadRequestException(`This work item is resolved. Reopen it to change: ${[...new Set(locked)].join(', ')}.`);
    }
    // A tick that is no longer true does not stay: a higher premium, less cashback, or money not yet back with the employee.
    if (changes.payment || changes.newPolicy !== undefined) {
      const next = (changes.payment ?? ticket.payment) as ITicketPayment | undefined;
      const type = changes.ticketType ?? ticket.ticketType;
      if (next?.collected && !isSettled(type, next, changes.newPolicy ?? ticket.newPolicy)) {
        const open = { ...next, collected: false };
        changes.payment = type === 'Insurance' ? followCollected(open, changes.newPolicy ?? ticket.newPolicy) : open;
      }
    }
    if (changes.creditCardTicketData !== undefined) {
      if (CREDIT_CARD_TYPES.includes(changes.ticketType ?? ticket.ticketType)) changes.creditCardTicketData = parseCreditCardDetails(changes.creditCardTicketData);
      else delete changes.creditCardTicketData;
    }
    if (finalizingDraft) {
      const { customer, vehicle } = await this.resolveCustomerAndVehicle(rest);
      changes.customerId = customer?.id ?? null;
      changes.vehicleId = vehicle?.id ?? null;
      changes.isDraft = false;
      changes.draftExpiresAt = null;
      changes.draftFormData = null;
    }
    if (isAdminOrSuper(user)) {
      // Saving a form that did not change the person must not touch the assignment (older rows have only a name).
      if (changes.assignedToId !== undefined && (changes.assignedToId || null) === (ticket.assignedToId ?? null)) delete changes.assignedToId;
      await this.resolveAssignee(changes, user);
    }
    // Moving to another status always needs a comment; saving a form that leaves the status alone does not.
    const comment = typeof note === 'string' ? note.trim() : '';
    const moved = !finalizingDraft && changes.status !== undefined && changes.status !== ticket.status;
    // Finishing a daily activity (Resolved by the employee, Closed by the admin) needs no comment; "not completed" and every other move do.
    const completingDaily = (changes.ticketType ?? ticket.ticketType) === 'DailyActivity' && (changes.status === 'Resolved' || changes.status === 'Closed');
    if (moved && !comment && !completingDaily) throw new BadRequestException('Add a comment before changing the status.');
    const issuedPolicy = withReferral(
      changes.newPolicy ?? ticket.newPolicy,
      changes.referredById !== undefined ? changes.referredById : ticket.referredById,
      changes.referredById !== undefined ? changes.referredByName : ticket.referredByName,
    );
    if (moved && changes.status === 'Lost') {
      const problem = lostProblem(changes.ticketType ?? ticket.ticketType, changes.payment ?? ticket.payment, changes.newPolicy ?? ticket.newPolicy);
      if (problem) throw new BadRequestException(problem);
    }
    // All the money has to be in before the work counts as resolved, and is checked again on closing.
    if ((changes.status === 'Resolved' || changes.status === 'Closed') && changes.status !== ticket.status) {
      const problem = paymentProblem(changes.ticketType ?? ticket.ticketType, changes.payment ?? ticket.payment, changes.newPolicy ?? ticket.newPolicy, changes.status);
      if (problem) throw new BadRequestException(problem);
    }
    if (changes.status === 'Closed' && ticket.status !== 'Closed' && !NO_CASHBACK_TYPES.includes(changes.ticketType ?? ticket.ticketType)) {
      const ticketType = changes.ticketType ?? ticket.ticketType;
      const payment = changes.payment ?? ticket.payment;
      // Money that is owed has to be in before the work item is closed; for insurance, "Payment collected" (checked above) is the record of it.
      if (ticketType === 'Insurance') {
        if (payment.paymentStatus !== 'Paid') changes.payment = followCollected(payment, issuedPolicy);
      } else if (Number(payment?.amount) > 0 && payment?.paymentStatus !== 'Paid') throw new BadRequestException('Record the payment as Paid before closing this work item.');
      if ((changes.ticketType ?? ticket.ticketType) === 'Insurance') {
        const missing = missingNewPolicy(issuedPolicy, ticket.documents ?? []);
        if (missing.length) throw new BadRequestException(`Fill in the New Policy Details before closing: ${missing.join(', ')}.`);
      }
      // For insurance the cashback and referral commission come from the New Policy Details, which is where they are entered.
      changes.cashback = requireCashback(body.cashback ?? ((changes.ticketType ?? ticket.ticketType) === 'Insurance' ? cashbackFromNewPolicy(issuedPolicy) : undefined), issuedPolicy?.referralCommission,
        (changes.ticketType ?? ticket.ticketType) === 'Insurance' && issuedPolicy?.cashbackGiven === 'discount',
        (changes.ticketType ?? ticket.ticketType) === 'Insurance' && issuedPolicy?.referralGiven === 'discount');
    }
    // Finished work has an owner: the renewal reminders go to them. Staff finishing work nobody has takes it as theirs.
    const ends = moved && (changes.status === 'Resolved' || changes.status === 'Closed');
    let takenOver = false;
    if (ends && !NO_CASHBACK_TYPES.includes(changes.ticketType ?? ticket.ticketType) && !(changes.assignedToId !== undefined ? changes.assignedToId : ticket.assignedToId)) {
      if (isAdminOrSuper(user)) throw new BadRequestException('Nobody is assigned to this work item. Choose who looks after this customer (Edit, Assigned To) first.');
      takenOver = changes.assignedToId === undefined;
      if (takenOver) Object.assign(changes, { assignedToId: user.id, assignedToName: user.name });
    }
    // Resolving or closing an insurance item means the new policy is in place: its expiry replaces the old one and the
    // next renewal goes on the calendar. It can also be corrected later on a resolved or closed item.
    let renewal: string | null = null;
    const finishing = moved && (changes.status === 'Resolved' || changes.status === 'Closed');
    const correcting = !moved && body.renewalDate !== undefined && ['Resolved', 'Closed'].includes(ticket.status);
    // The same goes for a new policy expiry saved in New Policy Details after the item was resolved or closed.
    const issuedExpiry = changes.newPolicy?.expiryDate;
    const issuedLater = !moved && ['Resolved', 'Closed'].includes(ticket.status) && !!issuedExpiry && issuedExpiry > todayIst() && issuedExpiry !== ticket.newPolicy?.expiryDate;
    if ((changes.ticketType ?? ticket.ticketType) === 'Insurance' && (finishing || correcting || issuedLater)) {
      renewal = requireRenewalDate(body.renewalDate ?? (changes.newPolicy ?? ticket.newPolicy)?.expiryDate);
      const policy = { ...(ticket.policy ?? EMPTY_POLICY), ...(changes.policy ?? {}) };
      const before = policy.expiryDate ? { previousExpiryDate: policy.expiryDate, previousStartDate: policy.startDate } : {};
      if (policy.expiryDate !== renewal) changes.policy = { ...policy, ...(finishing && !policy.previousExpiryDate ? before : {}), startDate: startOfTerm(renewal, (insurance ?? await this.insuranceDetailsOf(ticket.id))?.planDurationYears ?? 1), expiryDate: renewal };
    }
    // Reopened: the policy being renewed is the old one again.
    if (moved && !finishing && ['Resolved', 'Closed'].includes(ticket.status) && ticket.policy?.previousExpiryDate) {
      const { previousExpiryDate, previousStartDate, ...policy } = { ...ticket.policy, ...(changes.policy ?? {}) };
      changes.policy = { ...policy, expiryDate: previousExpiryDate, startDate: previousStartDate ?? policy.startDate };
    }
    const money = [
      ...(insurance ? diffNamedAmounts(await this.insuranceDetailsOf(ticket.id), insurance.newCoverType === 'Third Party' ? { ...insurance, newIdv: null } : insurance) : []),
      ...(loan ? diffNamedAmounts(await this.tickets.manager.getRepository(LoanDetails).findOne({ where: { ticketId: ticket.id } }), loan, 'Loan: ') : []),
    ];
    const updated = await this.tickets.manager.transaction(async (m) => {
      await this.assertUnchanged(m, ticket);
      if (identity) { await lockInsuranceVehicles(m); await this.assertVehicleNotTaken(identity, user, m); }
      await this.saveAmountRows(m, ticket.id, money, user);
      money.push(...await this.applyChanges(m, ticket, changes, user, takenOver));
      // Saving the new policy puts its renewal on the calendar: on the expiry date, and again one month before it.
      const issued = changes.newPolicy as { expiryDate?: string } | null | undefined;
      if (issued?.expiryDate && issued.expiryDate > todayIst() && !renewal && ticket.ticketType === 'Insurance') {
        const who = { refId: ticket.id, ownerId: ticket.assignedToId, actorId: user.id };
        const what = `${ticket.vehicleRegNo ?? ticket.ticketNumber} — ${ticket.customerName}`;
        await addRenewalToCalendar(m, { ...who, date: issued.expiryDate, title: `Renewal due: ${what}` });
        await addRenewalStartToCalendar(m, { ...who, expiry: issued.expiryDate, title: `Start renewal (policy expires ${issued.expiryDate.split('-').reverse().join('/')}): ${what}` });
      }
      if (renewal) {
        await addFollowUpToCalendar(m, { refId: ticket.id, ownerId: ticket.assignedToId, actorId: user.id, partnerId: ticket.referredById, expiry: renewal,
          title: `Renewal follow-up (policy expires ${renewal.split('-').reverse().join('/')}): ${ticket.vehicleRegNo ?? ticket.ticketNumber} — ${ticket.customerName}` });
        await addRenewalToCalendar(m, {
          refId: ticket.id, ownerId: ticket.assignedToId, actorId: user.id, date: renewal,
          title: `Renewal due: ${ticket.vehicleRegNo ?? ticket.ticketNumber} — ${ticket.customerName}`,
        });
      }
      if (loan) {
        await this.saveLoanDetails(m, ticket.id, loan);
        await m.getRepository(TicketHistory).save(m.getRepository(TicketHistory).create({
          ticketId: ticket.id, changedById: user.id, changedByName: user.name, fieldChanged: 'loan details', oldValue: null, newValue: 'saved',
        }));
      }
      if (insurance) {
        await this.saveInsuranceDetails(m, ticket.id, insurance);
        // The history says that they changed, without copying the customer's personal details into it.
        await m.getRepository(TicketHistory).save(m.getRepository(TicketHistory).create({
          ticketId: ticket.id, changedById: user.id, changedByName: user.name, fieldChanged: 'insurance details', oldValue: null, newValue: 'saved',
        }));
      }
      // Not interested this year: nobody is to be reminded about it any more.
      if (moved && changes.status === 'Lost' && ticket.ticketType === 'Insurance') await removeRenewalFromCalendar(m, ticket.id, `Renewal due: ${ticket.vehicleRegNo ?? ticket.ticketNumber} — ${ticket.customerName}`);
      if (moved && comment) await this.insertComment(m, ticket.id, comment, user);
      return this.format(ticket);
    });
    await this.noteAmounts(ticket, money, user);
    return updated;
  }

  async updateStatus(id: string, status: TicketStatus, note: string | undefined, user: AuthUser, cashback?: CashbackDto, renewalDate?: string) {
    await this.update(id, { status, note, cashback, renewalDate }, user);
    return { message: 'Status updated' };
  }

  async updatePayment(id: string, body: Record<string, any>, user: AuthUser) {
    const { ticket } = await this.load(id, user);
    // An insurance premium recorded as paid by hand needs proof, except for cash and cheque: the transaction ID and a screenshot.
    if (body.paymentStatus === 'Paid' && ticket.ticketType === 'Insurance' && ticket.payment?.paymentStatus !== 'Paid') {
      const mode = String(body.paymentMode ?? ticket.payment?.paymentMode ?? '');
      if (mode && !['Cash', 'Cheque'].includes(mode)) {
        if (!String(body.transactionId ?? ticket.payment?.transactionId ?? '').trim()) throw new BadRequestException('Enter the transaction ID before marking this as paid.');
        if (!(ticket.documents ?? []).some((d) => d.type === 'PaymentProof')) throw new BadRequestException('Attach the screenshot of the customer\'s payment before marking this as paid.');
      }
    }
    if (body.collected === true && ticket.payment?.collected !== true && ticket.ticketType === 'Insurance') {
      const open = missingRepayment(ticket.newPolicy, ticket.documents ?? []);
      if (open.length) throw new BadRequestException(`An Askus employee paid this for the customer. Still needed: ${open.join(', ')}.`);
    }
    const { reason, ...sent } = body;
    const unticking = sent.collected === false && ticket.payment?.collected === true;
    const why = typeof reason === 'string' ? reason.trim().slice(0, 500) : '';
    if (unticking && !why) throw new BadRequestException('Say why "Payment collected" is being unticked.');
    const payment = { ...ticket.payment, ...sent };
    if (sent.collected === true) {
      const { remaining } = paymentBalance(ticket.ticketType, payment, ticket.newPolicy);
      if (remaining > 0) throw new BadRequestException(`Payment pending: ${rupees(remaining)} remaining. Collect the full amount before ticking "Payment collected".`);
    }
    const ticked = ticket.ticketType === 'Insurance' && typeof body.collected === 'boolean' && body.paymentStatus === undefined;
    await this.update(id, { payment: ticked ? followCollected(payment, ticket.newPolicy) : payment }, user, unticking);
    if (unticking) await this.insertComment(this.tickets.manager, id, `"Payment collected" unticked: ${why}`, user);
    return { message: 'Payment updated' };
  }

  /** The payment as it will be saved. Settled amounts are fixed, and the receipts can only change through their own actions. */
  private nextPayment(ticket: Ticket, sent: Partial<ITicketPayment>, user: AuthUser, unticking: boolean): ITicketPayment {
    const now = ticket.payment;
    const next = { ...now, ...sent, receipts: now?.receipts } as ITicketPayment;
    const insurance = ticket.ticketType === 'Insurance';
    if (isSettled(ticket.ticketType, now, ticket.newPolicy)) {
      if (unticking && ticket.status === 'Resolved') throw new BadRequestException('This work item is resolved. Reopen it to change the payment.');
      // Insurance takes its total from the policy, so the tracked amount is not a figure of its own there.
      const fixed = (['collectedAmount', 'cashbackAmount', ...(insurance ? [] : ['amount'])] as (keyof ITicketPayment)[]).some((k) => Number(next[k] ?? 0) !== Number(now?.[k] ?? 0));
      if (fixed || (!unticking && (next.collected !== true || (now.paymentStatus === 'Paid' && next.paymentStatus !== 'Paid')))) {
        throw new BadRequestException('"Payment collected" is ticked, so the payment is locked. Untick it with a reason first.');
      }
      return next;
    }
    const more = Math.round((Number(next.collectedAmount ?? 0) - Number(now?.collectedAmount ?? 0)) * 100) / 100;
    if (more < 0) throw new BadRequestException('The collected amount cannot be lowered. Cancel the wrong entry in the list of money received.');
    return more > 0 ? addReceipt({ ...next, collectedAmount: now?.collectedAmount }, { amount: more, receivedOn: todayIst(), byName: user.name }) : next;
  }

  /** Changes the list of money received on the row as it is now, so two people entering money at once both count. */
  private async changeReceipts(id: string, user: AuthUser, change: (ticket: Ticket) => { payment: ITicketPayment; comment?: string }) {
    await this.load(id, user);
    const { ticket, money } = await this.tickets.manager.transaction(async (m) => {
      const ticket = await m.getRepository(Ticket).findOneOrFail({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (isLocked(ticket)) throw new BadRequestException(lockedText(ticket));
      if (isSettled(ticket.ticketType, ticket.payment, ticket.newPolicy)) {
        throw new BadRequestException(ticket.status === 'Resolved' ? 'This work item is resolved. Reopen it to change the payment.' : '"Payment collected" is ticked, so the payment is locked. Untick it with a reason first.');
      }
      const { payment, comment } = change(ticket);
      // Whatever was ticked before was not true any more, or the payment would be locked.
      const next = payment.collected ? { ...payment, collected: false } : payment;
      const money = await this.applyChanges(m, ticket, { payment: ticket.ticketType === 'Insurance' ? followCollected(next, ticket.newPolicy) : next }, user);
      if (comment) await this.insertComment(m, id, comment, user);
      return { ticket, money };
    });
    await this.noteAmounts(ticket, money, user);
    return { message: 'Payment updated' };
  }

  async addReceipt(id: string, r: { amount: number; receivedOn?: string; mode?: string }, user: AuthUser) {
    const receivedOn = r.receivedOn ?? todayIst();
    if (receivedOn > todayIst()) throw new BadRequestException('The date the money came in cannot be in the future.');
    return this.changeReceipts(id, user, (ticket) => {
      const { netPayable, remaining } = paymentBalance(ticket.ticketType, ticket.payment, ticket.newPolicy);
      // Catches a slipped digit. Before the premium is known there is nothing to compare with.
      if (netPayable > 0 && r.amount > remaining) throw new BadRequestException(`Only ${rupees(remaining)} is left to collect on the saved details. Check the amount.`);
      return { payment: addReceipt(ticket.payment, { amount: r.amount, receivedOn, mode: r.mode, byName: user.name }) };
    });
  }

  /** A wrong entry stays in the list, crossed out, with who cancelled it and why. */
  async cancelReceipt(id: string, receiptId: string, reason: string, user: AuthUser) {
    return this.changeReceipts(id, user, (ticket) => {
      const receipts = receiptsOf(ticket.payment);
      const wrong = receipts.find((r) => r.id === receiptId && !r.cancelled);
      if (!wrong) throw new NotFoundException('That entry was not found, or is already cancelled.');
      if (wrong.transactionId) throw new BadRequestException('This money came in through the payment gateway, so it cannot be cancelled here.');
      const cancelled = { byName: user.name, at: new Date().toISOString(), reason };
      return {
        payment: withReceipts(ticket.payment, receipts.map((r) => (r === wrong ? { ...r, cancelled } : r))),
        comment: `Cancelled the entry of ${rupees(wrong.amount)} received: ${reason}`,
      };
    });
  }

  private async saveAmountRows(m: EntityManager, ticketId: string, changes: AmountChange[], user: AuthUser) {
    if (!changes.length) return;
    const repo = m.getRepository(TicketHistory);
    await repo.save(changes.map((c) => repo.create({ ticketId, changedById: user.id, changedByName: user.name, ...amountRow(c) })));
  }

  /** The same changes in the staff activity feed, which outlives the work item. Written once they are safely saved. */
  private async noteAmounts(ticket: Pick<Ticket, 'id' | 'ticketNumber'>, changes: AmountChange[], user: AuthUser) {
    await this.activity.logAmounts(user, { module: 'tickets', entityType: 'ticket', entityId: ticket.id, entityLabel: ticket.ticketNumber }, changes.filter((c) => !HISTORY_ONLY.test(c.field)));
  }

  /** Returns the amounts that changed. */
  private async applyChanges(m: EntityManager, ticket: Ticket, changes: Record<string, any>, user: AuthUser, takenOver = false): Promise<AmountChange[]> {
    const money: AmountChange[] = [];
    const rows: Partial<TicketHistory>[] = [];
    const log = (field: string, oldV: unknown, newV: unknown) => rows.push({
      ticketId: ticket.id, changedById: user.id, changedByName: user.name, fieldChanged: field, oldValue: asText(oldV), newValue: asText(newV),
    });

    for (const [key, next] of Object.entries(changes)) {
      const prev = (ticket as unknown as Record<string, unknown>)[key];
      const same = key === 'dueDate' ? dateText(prev) === dateText(next) : asText(prev) === asText(next);
      if (same) continue;

      if (key === 'status') {
        if (!TICKET_STATUSES.includes(next)) throw new BadRequestException('Unknown status');
        // A daily activity can be marked "not completed" (Reopened) from any state, not only after it was finished.
        const notCompleted = ticket.ticketType === 'DailyActivity' && next === 'Reopened';
        if (!notCompleted && !STATUS_FLOW[ticket.status]?.includes(next)) throw new BadRequestException(`A ${ticket.status} ticket cannot move to ${next}.`);
        assertCanClose(next, user);
        ticket.status = next;
        const now = new Date();
        if (next === 'Resolved') ticket.resolvedAt = now;
        if (next === 'Closed') { ticket.closedAt = now; ticket.resolvedAt ??= now; }
        if (next === 'Lost') ticket.closedAt = now;
        if (next === 'Reopened') { ticket.resolvedAt = null; ticket.closedAt = null; }
      } else if (key === 'assignedToId' || key === 'assignedToName') {
        if (!takenOver && !isAdminOrSuper(user)) throw new ForbiddenException('Only an admin can assign a ticket.');
        (ticket as unknown as Record<string, unknown>)[key] = next ?? null;
      } else if (key === 'ticketType' && !isAdminOrSuper(user)) {
        throw new ForbiddenException('Only an admin can change the category.');
      } else {
        (ticket as unknown as Record<string, unknown>)[key] = key === 'dueDate' ? (next ? new Date(next) : null) : next;
      }
      const amounts = ticketAmounts(key, prev, next);
      money.push(...amounts);
      for (const c of amounts) rows.push({ ticketId: ticket.id, changedById: user.id, changedByName: user.name, ...amountRow(c) });
      if (key === 'payment') {
        const p = next as Ticket['payment'];
        const previous = prev as Ticket['payment'] | undefined;
        log('payment', null, `${p?.paymentStatus ?? 'updated'}${p?.amount ? ` — ₹${p.amount}` : ''}`);
        if (p?.collectedAmount !== previous?.collectedAmount) {
          // Kept as plain numbers: the dashboard and collection reports add these rows up.
          log('collected amount', previous?.collectedAmount ?? 0, p?.collectedAmount ?? 0);
          money.push({ field: 'Collected amount', from: rupees(previous?.collectedAmount ?? 0), to: rupees(p?.collectedAmount ?? 0) });
        }
        if (p?.collected !== previous?.collected) log('payment collected', previous?.collected ?? false, p?.collected ?? false);
      } else if (key === 'linkedTicketId') {
        const ids = [prev, next].filter((x): x is string => !!x);
        const numbers = new Map((await m.getRepository(Ticket).find({ where: { id: In(ids) }, select: { id: true, ticketNumber: true }, withDeleted: true })).map((t) => [t.id, t.ticketNumber]));
        log('insurance work item', numbers.get(prev as string) ?? null, numbers.get(next as string) ?? null);
      } else if (key === 'newPolicy') {
        log('new policy details', null, 'saved');
      } else if (key === 'cashback') {
        log('cashback', prev ? cashbackText(prev as Cashback) : null, cashbackText(next as Cashback));
      } else if (!SILENT_FIELDS.has(key)) log(key, prev, next);
    }
    // A reassignment already reads clearly from the name; the raw id row would just be noise.
    if (rows.some((r) => r.fieldChanged === 'assignedToName')) rows.splice(0, rows.length, ...rows.filter((r) => r.fieldChanged !== 'assignedToId'));
    if (!rows.length) return money;
    await m.getRepository(Ticket).save(ticket);
    await m.getRepository(TicketHistory).save(rows.map((r) => m.getRepository(TicketHistory).create(r)));
    return money;
  }

  private async insertComment(m: EntityManager, ticketId: string, body: string, user: AuthUser) {
    return m.getRepository(TicketComment).save(m.getRepository(TicketComment).create({ ticketId, userId: user.id, userName: user.name, body }));
  }

  /** Comments are append-only: they can be added, never edited or removed. */
  async addComment(id: string, note: string, user: AuthUser) {
    await this.load(id, user);
    await this.insertComment(this.tickets.manager, id, note, user);
    return { message: 'Comment added' };
  }

  async addDocument(id: string, file: Express.Multer.File, type: string, user: AuthUser) {
    const { ticket } = await this.load(id, user);
    const docType = (['RC', 'Insurance'].includes(type) ? type : 'Other') as 'RC' | 'Insurance' | 'Other';
    const fileUrl = `/uploads/${file.filename}`;
    await this.tickets.manager.transaction(async (m) => {
      await this.changeDocuments(m, ticket, (docs) => [
        ...docs,
        { id: randomUUID(), type: docType, fileName: file.originalname, fileUrl, fileSizeBytes: file.size, uploadedAt: new Date().toISOString() },
      ]);
      await m.getRepository(TicketHistory).save(m.getRepository(TicketHistory).create({
        ticketId: id, changedById: user.id, changedByName: user.name, fieldChanged: 'document', oldValue: null, newValue: `${docType} copy (${file.originalname})`,
      }));
    });
    return { message: 'Document uploaded', fileUrl };
  }

  // ───────────────────────── Premium Intimation (generated document) ─────────────────────────

  async savePremiumIntimation(id: string, data: PremiumIntimationData, user: AuthUser) {
    const { ticket } = await this.load(id, user);
    if (isLocked(ticket)) throw new BadRequestException(lockedText(ticket));
    if (ticket.ticketType !== 'Insurance') throw new BadRequestException('Premium Intimation is only available on Insurance work items.');
    const totals = computePremiumIntimationTotals(data);
    const details = await this.insuranceDetailsOf(id);
    const ctx = {
      insuredName: ticket.customerName,
      vehicleRegNo: ticket.vehicleRegNo ?? '',
      policyTypeLabel: details?.newCoverType ?? ticket.policy?.policyType ?? '',
      totalIdv: details?.newIdv ?? ticket.policy?.idv ?? null,
      fuelType: details?.fuelType ?? null,
    };
    // This is what goes to the customer, so its PDF leaves out the OD/TP line items and shows only the totals.
    const customerPdf = await renderPremiumIntimationPdf(ctx, data, totals, { customerCopy: true });
    const money = intimationAmounts(ticket.premiumIntimation as never, { ...data, ...totals });
    ticket.premiumIntimation = { ...data, ...totals } as unknown as Record<string, unknown>;
    const customerDocumentId = await this.storeGeneratedPdf(
      ticket, 'PremiumIntimationCustomer', 'premium-intimation-customer', 'Premium Intimation (Customer)', customerPdf, user, money,
    );
    return { message: 'Premium Intimation saved', data: ticket.premiumIntimation, documentId: customerDocumentId, customerDocumentId };
  }

  async saveQuotationComparison(id: string, body: QuotationComparisonData & { was?: object; overwrite?: boolean }, user: AuthUser) {
    const { was, overwrite, ...input } = body;
    const { ticket } = await this.load(id, user);
    if (isLocked(ticket)) throw new BadRequestException(lockedText(ticket));
    if (was && !overwrite && stable(was) !== stable(ticket.quotationComparison ?? {})) {
      const rows = (ticket.quotationComparison as unknown as QuotationComparisonData | null)?.rows ?? [];
      throw await this.clash(ticket, user, `the quotations (now ${rows.map((r) => r.insurer.trim()).join(', ') || 'empty'})`);
    }
    const details = await this.insuranceDetailsOf(id);
    const goodsCarriage = details?.vehicleUsage === 'Goods Carrying';
    const data = withQuoteCalculations(input, !!referrerOf(ticket), goodsCarriage);
    if (ticket.ticketType !== 'Insurance') throw new BadRequestException('Quotations are only available on Insurance work items.');
    if (hasDuplicateQuote(data.rows)) throw new BadRequestException('The same insurance company is entered twice with the same Booked Via. Choose a different Booked Via for one of them.');
    if (!data.rows.length) throw new BadRequestException('Add at least one insurance company.');
    for (const r of input.rows) {
      const problem = marginProblem(r);
      if (problem) throw new BadRequestException(`${r.insurer}: ${problem}.`);
    }
    for (const r of data.rows) {
      const problem = addonProblem(r) ?? (r.paymentLink && !isPaymentLink(r.paymentLink) ? 'the payment link must start with https:// or upi://pay' : null);
      if (problem) throw new BadRequestException(`${r.insurer}: ${problem}.`);
    }
    const ctx = {
      customerName: ticket.customerName,
      vehicleRegNo: ticket.vehicleRegNo ?? '',
      makeModel: ticket.vehicleName ?? '',
      expiryDate: ticket.policy?.expiryDate || null,
      registrationDate: details?.registrationDate ?? null,
      fuelType: details?.fuelType ?? null,
    };
    // A PDF is kept and reopened, so the link inside it lasts longer than a sent one.
    const origin = webOrigin(process.env);
    const webUrl = origin && process.env.JWT_SECRET ? `${origin}/q/${makeQuoteToken(process.env.JWT_SECRET, ticket.id, Date.now() + PDF_LINK_DAYS * 24 * 60 * 60_000)}` : null;
    const customerPdf = await renderQuotationPdf(ctx, data, { webUrl, upi: upiPayee(process.env), gateway: gatewayConfigured(process.env), paid: ticket.payment?.paymentStatus === 'Paid' });
    const money = quoteAmounts(ticket.quotationComparison as unknown as QuotationComparisonData | null, data);
    ticket.quotationComparison = data as unknown as Record<string, unknown>;
    const customerDocumentId = await this.storeGeneratedPdf(ticket, 'QuotationCustomer', 'quotation-customer', 'Insurance Quotation', customerPdf, user, money);
    return { message: 'Quotations saved', data: ticket.quotationComparison, customerDocumentId };
  }

  /**
   * Stores a PDF the server generated under a fixed key per work item, so regenerating replaces it, and saves the
   * ticket (including any field the caller already set on it) with the document attached once.
   */
  private async storeGeneratedPdf(ticket: Ticket, type: ITicketDocument['type'], slug: string, title: string, pdf: Buffer, user: AuthUser, money: AmountChange[] = []) {
    const key = `ticket-docs/${ticket.id}/${slug}.pdf`;
    await this.storage.putObject(key, pdf, 'application/pdf');
    const existing = (ticket.documents ?? []).find((d) => d.type === type);
    const doc: ITicketDocument = existing
      ? { ...existing, fileSizeBytes: pdf.length, uploadedAt: new Date().toISOString() }
      : {
          id: randomUUID(), type, fileName: `${title} - ${ticket.vehicleRegNo || ticket.ticketNumber}.pdf`,
          fileUrl: '', storageKey: key, fileSizeBytes: pdf.length, uploadedAt: new Date().toISOString(),
        };
    await this.tickets.manager.transaction(async (m) => {
      // Making the PDF takes a while: someone may have saved meanwhile.
      await this.assertUnchanged(m, ticket);
      ticket.documents = existing ? ticket.documents.map((d) => (d.id === existing.id ? doc : d)) : [...(ticket.documents ?? []), doc];
      await m.getRepository(Ticket).save(ticket);
      await m.getRepository(TicketHistory).save(m.getRepository(TicketHistory).create({
        ticketId: ticket.id, changedById: user.id, changedByName: user.name, fieldChanged: 'document', oldValue: null, newValue: `${title} generated`,
      }));
      await this.saveAmountRows(m, ticket.id, money, user);
    });
    await this.noteAmounts(ticket, money, user);
    return doc.id;
  }

  // ───────────────────────── private files (customer documents and photos) ─────────────────────────

  async fileUploadUrl(id: string, body: { kind: string; contentType: string; size: number }, user: AuthUser, baseUrl: string) {
    await this.load(id, user);
    const ext = FILE_TYPES[body.contentType];
    if (!ext || (body.kind === 'VehiclePhoto' || body.kind === 'CardImage' ? ext === 'pdf' : ext === 'webp')) throw new BadRequestException('This file type is not allowed.');
    const key = `ticket-docs/${id}/${randomUUID()}.${ext}`;
    const uploadUrl = this.storage.configured
      ? this.storage.signUpload(key, body.contentType, body.size)
      : this.storage.signLocal('PUT', key, body.size, baseUrl);
    return { key, uploadUrl };
  }

  async addFile(id: string, body: { kind: ITicketDocument['type']; key: string; fileName: string; size: number }, user: AuthUser) {
    const { ticket } = await this.load(id, user);
    if (isPartnerOnly(user) && !partnerMayAttach(body.kind)) throw new ForbiddenException('Only the Askus team can attach this document.');
    // Only a key issued for this work item, and not already attached.
    if (!new RegExp(`^ticket-docs/${ticket.id}/[0-9a-f-]{36}\\.(pdf|jpg|png|webp|docx?|xlsx?)$`).test(body.key)) throw new BadRequestException('That file reference is not valid.');
    if ((ticket.documents ?? []).some((d) => d.storageKey === body.key)) throw new BadRequestException('That file is already attached.');
    const doc: ITicketDocument = { id: randomUUID(), type: body.kind, fileName: body.fileName.slice(0, 160), fileUrl: '', storageKey: body.key, fileSizeBytes: body.size, uploadedAt: new Date().toISOString() };
    await this.tickets.manager.transaction(async (m) => {
      await this.changeDocuments(m, ticket, (docs) => [...docs, doc]);
      await m.getRepository(TicketHistory).save(m.getRepository(TicketHistory).create({
        ticketId: id, changedById: user.id, changedByName: user.name, fieldChanged: 'document', oldValue: null, newValue: `${doc.type} (${doc.fileName})`,
      }));
    });
    return { id: doc.id };
  }

  async fileDownloadUrl(id: string, docId: string, user: AuthUser, baseUrl: string) {
    const { ticket } = await this.loadForView(id, user);
    const doc = (ticket.documents ?? []).find((d) => d.id === docId);
    if (!doc?.storageKey || (isPartnerOnly(user) && !partnerMaySee(doc))) throw new NotFoundException('Document not found');
    await this.activity.log(user, {
      module: 'tickets', action: 'ticket.document_viewed', entityType: 'ticket', entityId: id, entityLabel: ticket.ticketNumber,
      summary: `${ticket.ticketNumber}: opened ${doc.type}`,
    });
    const url = this.storage.configured
      ? this.storage.signDownload(doc.storageKey, doc.fileName)
      : this.storage.signLocal('GET', doc.storageKey, 0, baseUrl);
    return { url };
  }

  /**
   * A link the customer can open without signing in, for sending on WhatsApp, SMS or email. Only the customer copies
   * (never Askus's own quotation with commission and margin) can be shared this way, and the link stops working after
   * CUSTOMER_LINK_DAYS days.
   */
  async customerShareLink(id: string, docId: string, user: AuthUser, baseUrl: string) {
    const { ticket } = await this.load(id, user);
    const doc = (ticket.documents ?? []).find((d) => d.id === docId);
    if (!doc?.storageKey) throw new NotFoundException('Document not found');
    if (!CUSTOMER_SHAREABLE.includes(doc.type)) throw new ForbiddenException('Only the customer copy can be sent to the customer.');
    const seconds = CUSTOMER_LINK_DAYS * 24 * 60 * 60;
    const url = this.storage.configured
      ? this.storage.signDownload(doc.storageKey, doc.fileName, seconds)
      : this.storage.signLocal('GET', doc.storageKey, 0, baseUrl, seconds);
    await this.activity.log(user, {
      module: 'tickets', action: 'ticket.customer_copy_shared', entityType: 'ticket', entityId: id, entityLabel: ticket.ticketNumber,
      summary: `${ticket.ticketNumber}: made a customer link for ${doc.type}`,
    });
    return { url, expiresAt: new Date(Date.now() + seconds * 1000).toISOString() };
  }

  /** Notes that staff sent (or copied, to send) a quotation, Premium Intimation or payment link, with the amounts it carried. */
  async recordSent(id: string, what: SentWhat, via: SentVia, user: AuthUser) {
    const { ticket } = await this.load(id, user);
    const amounts: AmountChange[] = [];
    const add = (field: string, n: unknown) => { if (n != null && Number(n) > 0) amounts.push({ field, from: null, to: rupees(Number(n)) }); };
    if (what === 'quotation') for (const r of (ticket.quotationComparison as unknown as QuotationComparisonData | null)?.rows ?? []) add(r.insurer.trim(), r.payable ?? r.policyAmount);
    if (what === 'premium_intimation') add('Total payable', ticket.premiumIntimation?.totalPayable);
    if (what === 'payment_link') add('Amount', ticket.payment?.linkAmount);
    const text = `${SENT_VIA[via]} ${SENT_WHAT[what]}${amounts.length ? `: ${amounts.map((a) => `${a.field} ${a.to}`).join(', ')}` : ''}`;
    await this.history.save(this.history.create({ ticketId: id, changedById: user.id, changedByName: user.name, fieldChanged: 'sent', oldValue: null, newValue: text }));
    await this.activity.log(user, {
      module: 'tickets', action: 'ticket.sent_to_customer', entityType: 'ticket', entityId: id, entityLabel: ticket.ticketNumber,
      summary: `${ticket.ticketNumber}: ${text}`, metadata: { what, via, amounts },
    });
    return { recorded: true };
  }

  private get linkSecret() {
    const secret = process.env.JWT_SECRET;
    if (!secret) throw new InternalServerErrorException('Links are not configured.');
    return secret;
  }

  /** A 7-day link to the web page that shows this vehicle's quotations to the customer. */
  async quotationWebLink(id: string, user: AuthUser) {
    const { ticket } = await this.load(id, user);
    if (!(ticket.quotationComparison as unknown as QuotationComparisonData | null)?.rows?.length) {
      throw new BadRequestException('Save the quotations on the Internal Quotes tab first.');
    }
    const expiresAt = Date.now() + CUSTOMER_LINK_DAYS * 24 * 60 * 60_000;
    await this.activity.log(user, {
      module: 'tickets', action: 'ticket.customer_copy_shared', entityType: 'ticket', entityId: id, entityLabel: ticket.ticketNumber,
      summary: `${ticket.ticketNumber}: made a customer web link for the quotations`,
    });
    return { token: makeQuoteToken(this.linkSecret, id, expiresAt), expiresAt: new Date(expiresAt).toISOString() };
  }

  /** The quotation picture for staff to view or attach: the same sheet as the customer's PDF and web page. */
  async quotationPreviewPng(id: string, user: AuthUser) {
    const { ticket } = await this.load(id, user);
    const data = ticket.quotationComparison as unknown as QuotationComparisonData | null | undefined;
    if (!data?.rows?.length) throw new BadRequestException('Save the quotations on the Internal Quotes tab first.');
    const details = await this.insuranceDetailsOf(ticket.id);
    return renderQuotationSheet({
      customerName: ticket.customerName, vehicleRegNo: ticket.vehicleRegNo ?? '', makeModel: ticket.vehicleName ?? '',
      fuelType: details?.fuelType ?? null, expiryDate: ticket.policy?.expiryDate || null, quoteDate: data.quoteDate ?? null, ccGvw: data.ccGvw ?? null,
      rows: data.rows.map((r) => ({ insurer: r.insurer, policyType: r.policyType, idv: r.idv, policyAmount: r.policyAmount, offer: r.offer, payable: r.payable, paymentLink: r.paymentLink })),
    }, { upi: upiPayee(process.env), gateway: gatewayConfigured(process.env), paid: ticket.payment?.paymentStatus === 'Paid' });
  }

  /** The page behind that link. It shows the quotations as saved now, so a correction reaches the customer. */
  async publicQuotation(token: string) {
    const gone = () => new NotFoundException('This link has expired or is not valid. Please ask Askus for a new one.');
    const id = readQuoteToken(this.linkSecret, token);
    const ticket = id ? await this.tickets.findOne({ where: { id } }) : null;
    const data = ticket?.quotationComparison as unknown as QuotationComparisonData | null | undefined;
    if (!ticket || !data?.rows?.length) throw gone();
    const details = await this.insuranceDetailsOf(ticket.id);
    const pdf = (ticket.documents ?? []).find((d) => d.type === 'QuotationCustomer');
    return {
      ...customerQuotation({
        customerName: ticket.customerName,
        vehicleRegNo: ticket.vehicleRegNo ?? '',
        makeModel: ticket.vehicleName ?? '',
        expiryDate: ticket.policy?.expiryDate || null,
        registrationDate: details?.registrationDate ?? null,
        fuelType: details?.fuelType ?? null,
        goodsCarriage: details?.vehicleUsage === 'Goods Carrying',
      }, data),
      reference: ticket.ticketNumber,
      upi: upiPayee(process.env),
      gateway: gatewayConfigured(process.env),
      paid: ticket.payment?.paymentStatus === 'Paid',
      pdfUrl: pdf?.storageKey && this.storage.configured ? this.storage.signDownload(pdf.storageKey, pdf.fileName, 3600) : null,
    };
  }

  /**
   * The customer copy's own bytes, so staff can send the file itself and not only a link. Served from here because the
   * browser is not always allowed to read the storage bucket directly.
   */
  async customerFile(id: string, docId: string, user: AuthUser, baseUrl: string) {
    const { ticket } = await this.load(id, user);
    const doc = (ticket.documents ?? []).find((d) => d.id === docId);
    if (!doc?.storageKey) throw new NotFoundException('Document not found');
    if (!CUSTOMER_SHAREABLE.includes(doc.type)) throw new ForbiddenException('Only the customer copy can be sent to the customer.');
    const url = this.storage.configured
      ? this.storage.signDownload(doc.storageKey, doc.fileName, 60)
      : this.storage.signLocal('GET', doc.storageKey, 0, baseUrl, 60);
    const res = await fetch(url, { signal: AbortSignal.timeout(20_000) }).catch(() => null);
    if (!res?.ok) throw new NotFoundException('The PDF could not be read. Save the quotations again.');
    return { fileName: doc.fileName, bytes: Buffer.from(await res.arrayBuffer()) };
  }

  async deleteDocument(id: string, docId: string, user: AuthUser) {
    const { ticket } = await this.load(id, user);
    const doc = (ticket.documents ?? []).find((d) => d.id === docId);
    if (!doc) throw new NotFoundException('Document not found');
    if (isLocked(ticket)) throw new BadRequestException(lockedText(ticket));
    if (ticket.status === 'Resolved' && PROOFS.includes(doc.type)) throw new BadRequestException('This work item is resolved. Reopen it to delete this file.');
    // Remove the stored file first: if that fails nothing has changed and the delete can be retried.
    if (doc.storageKey && this.storage.configured) await this.storage.delete(doc.storageKey);
    await this.tickets.manager.transaction(async (m) => {
      await this.changeDocuments(m, ticket, (docs) => docs.filter((d) => d.id !== docId));
      await m.getRepository(TicketHistory).save(m.getRepository(TicketHistory).create({
        ticketId: id, changedById: user.id, changedByName: user.name, fieldChanged: 'document', oldValue: `${doc.type} copy (${doc.fileName})`, newValue: null,
      }));
    });
    return { message: 'Document deleted' };
  }

  /**
   * Permanent delete (admins only): the row, its history and comments, and its files are removed and cannot be
   * restored. Only the activity log keeps a note of who deleted which item number. Customer and vehicle records stay.
   */
  async remove(id: string, user: AuthUser) {
    if (!isAdminOrSuper(user)) throw new ForbiddenException('Only an admin can delete a ticket.');
    const { ticket } = await this.load(id, user);
    // Files go first: if storage fails nothing has been deleted from the database and the delete can be retried.
    for (const doc of ticket.documents ?? []) await this.removeStoredFile(doc);
    await this.tickets.manager.transaction(async (m) => {
      await m.getRepository(TicketComment).delete({ ticketId: id });
      await m.getRepository(TicketHistory).delete({ ticketId: id });
      await m.getRepository(Ticket).delete({ id });
    });
    return { message: 'Ticket deleted', ticketNumber: ticket.ticketNumber };
  }

  /** Anyone may discard their own draft (it was never a real work item); nobody else's. */
  async discardDraft(id: string, user: AuthUser) {
    const ticket = await this.tickets.findOne({ where: { id } });
    if (!ticket || !ticket.isDraft || ticket.createdById !== user.id) throw new NotFoundException('Draft not found');
    await this.tickets.delete({ id });
    return { message: 'Draft discarded' };
  }

  /** Private storage (R2 or the local fallback), or the older /uploads folder. A file that is already gone is fine. */
  private async removeStoredFile(doc: ITicketDocument) {
    const root = join(__dirname, '..', '..');
    if (doc.storageKey) {
      if (this.storage.configured) await this.storage.delete(doc.storageKey);
      else await fs.rm(join(root, 'private-uploads', ...doc.storageKey.split('/')), { force: true });
    } else if (doc.fileUrl?.startsWith('/uploads/')) {
      await fs.rm(join(root, 'uploads', basename(doc.fileUrl)), { force: true });
    }
  }

  /** Loads a ticket this person may change. One they cannot even see looks exactly like "not found", so ids cannot be probed. */
  private async load(id: string, user: AuthUser) {
    const ticket = await this.tickets.findOne({ where: { id } });
    const scope = await this.access.scopeFor(user);
    if (ticket && this.access.canAccess(ticket, scope)) return { ticket, scope };
    if (ticket && this.access.canView(ticket, scope)) throw new ForbiddenException('This work item belongs to another team. You can view it but not change it.');
    throw new NotFoundException('Not found');
  }

  /** Loads a ticket to read only: an Admin may open any team's. */
  private async loadForView(id: string, user: AuthUser) {
    const ticket = await this.tickets.findOne({ where: { id } });
    const scope = await this.access.scopeFor(user);
    if (!ticket || !this.access.canView(ticket, scope)) throw new NotFoundException('Not found');
    return { ticket, scope };
  }
}
