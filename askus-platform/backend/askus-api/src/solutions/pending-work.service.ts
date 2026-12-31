import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AuthUser } from '../common/access';
import { plainVehicleNo } from './insurance-duplicates';
import { missingNewPolicy, withReferral } from './new-policy';
import { paymentProblem } from './payment-balance';
import { FollowUpDone } from './pending-work.entities';
import { forPartner, isPartnerOnly } from './partner-tickets';
import { policyExpiry } from './policy-expiry';
import { renewalsDue, todayIst } from './renewal-calendar';
import { RenewalListService } from './renewal-list.service';
import { Ticket, TicketStatus } from './solutions.entities';
import { isAdminOrSuper, isSuperAdmin, TicketAccessService } from './ticket-access.service';

const UNFINISHED: TicketStatus[] = ['Open', 'InProgress', 'AwaitingResponse', 'Reopened'];
const plain = (v: string | null | undefined) => (v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Why a resolved work item cannot be closed yet (tickets.service.ts makes the same checks when it is closed). */
export function closeProblem(t: Ticket): string | null {
  const unpaid = paymentProblem(t.ticketType, t.payment, t.newPolicy, 'Closed');
  if (unpaid || ['General', 'DailyActivity'].includes(t.ticketType)) return unpaid;
  if (t.ticketType === 'Insurance') {
    const missing = missingNewPolicy(withReferral(t.newPolicy, t.referredById, t.referredByName), t.documents ?? []);
    if (missing.length) return `Fill in the New Policy Details before closing: ${missing.join(', ')}.`;
  } else if (Number(t.payment?.amount) > 0 && t.payment?.paymentStatus !== 'Paid') return 'Record the payment as Paid before closing this work item.';
  return t.assignedToId ? null : 'Nobody is assigned to this work item. Choose who looks after this customer (Edit, Assigned To) first.';
}
const RANK = { Critical: 0, High: 1, Medium: 2, Low: 3 };

/**
 * What one person has to do: the work items that are theirs and not finished, and the renewal customers to follow up today.
 * An Admin or Super Admin also gets the resolved work items they may close.
 * An Askus Partner gets the open work items of their own customers (the Askus team completes those) and only the renewals they referred.
 */
@Injectable()
export class PendingWorkService {
  constructor(
    @InjectRepository(Ticket) private readonly tickets: Repository<Ticket>,
    @InjectRepository(FollowUpDone) private readonly done: Repository<FollowUpDone>,
    private readonly lists: RenewalListService,
    private readonly access: TicketAccessService,
  ) {}

  async mine(user: AuthUser) {
    const day = todayIst();
    const partner = isPartnerOnly(user);
    const qb = this.tickets.createQueryBuilder('t').where('t.isDraft = false AND t.status IN (:...open)', { open: UNFINISHED });
    if (partner) this.access.restrictToView(qb, 't', await this.access.scopeFor(user));
    // Theirs: assigned to them, or raised by them and given to nobody.
    else qb.andWhere(`(t.assignedToId = :me OR (t.createdById = :me::uuid AND COALESCE(t.assignedToId, '') = '' AND COALESCE(t.assignedToName, '') = ''))`, { me: user.id });
    const own = (await qb.orderBy('t.createdAt', 'ASC').getMany()).map((t) => forPartner(t, user));
    const item = (t: Ticket, blocker: string | null) => ({
      id: t.id, ticketNumber: t.ticketNumber, title: t.title, ticketType: t.ticketType, status: t.status, priority: t.priority,
      customer: t.customerName, mobile: t.customerMobile, vehicle: t.vehicleRegNo, vehicleName: t.vehicleName,
      insurer: t.newPolicy?.insurer ?? t.policy?.insurer ?? null, expiry: t.ticketType === 'Insurance' ? policyExpiry(t) || null : null, newExpiry: t.newPolicy?.expiryDate ?? null,
      dueDate: t.dueDate, notes: t.internalNotes, createdAt: t.createdAt, resolvedAt: t.resolvedAt, assignedTo: t.assignedToName, referredBy: partner ? null : t.referredByName,
      /** What still has to be done before it can be completed (or, once resolved, closed). */
      blocker,
    });
    const items = own.map((t) => item(t, partner ? null : paymentProblem(t.ticketType, t.payment, t.newPolicy, 'Resolved'))).sort((a, b) => RANK[a.priority] - RANK[b.priority]); // the sort keeps the oldest first within a priority

    const toClose = isAdminOrSuper(user)
      // Only what they may close: an Admin's own teams' work, everything for a Super Admin. Longest waiting first.
      ? (await this.access.restrict(this.tickets.createQueryBuilder('t').where(`t.isDraft = false AND t.status = 'Resolved'`), 't', await this.access.scopeFor(user))
        .orderBy('t.resolvedAt', 'ASC', 'NULLS FIRST').getMany()).map((t) => item(t, closeProblem(t)))
      : [];

    const all = await this.followUps(user, day);
    const ticked = new Set((await this.done.find({ where: { userId: user.id, day } })).map((d) => d.refId));
    // A renewal they already have a work item for is in the list above.
    const mine = new Set(own.filter((t) => t.ticketType === 'Insurance').map((t) => plain(t.vehicleRegNo)).filter(Boolean));
    const followUps = all.filter((f) => !mine.has(plain(f.vehicle))).map((f) => ({ ...f, done: ticked.has(f.id) }));
    return { day, items, toClose, followUps, canComplete: !partner };
  }

  /** The renewals to follow up on `day`, as in the daily email: all of them for staff, those they referred for a partner. Also their own from Insurance Leads. */
  private async followUps(user: AuthUser, day: string) {
    const partner = isPartnerOnly(user);
    const due = (await this.lists.dueOn(day)).filter((d) => !partner || d.partnerId === user.id);
    const calendar = await renewalsDue(this.tickets.manager, user.id, isSuperAdmin(user));
    const known = calendar.length ? new Set((await this.tickets.find({ where: { id: In(calendar.map((c) => c.refId)) }, select: { id: true }, withDeleted: true })).map((t) => t.id)) : new Set<string>();
    const plates = [...new Set(due.map((d) => plain(d.vehicle)).filter(Boolean))];
    const open = plates.length && !partner ? await this.tickets.createQueryBuilder('t')
      .where(`t.isDraft = false AND t.ticketType = 'Insurance' AND t.status IN (:...open) AND ${plainVehicleNo('t.vehicle_reg_no')} IN (:...plates)`, { open: UNFINISHED, plates }).getMany() : [];
    const working = new Map(open.map((t) => [plain(t.vehicleRegNo), t]));
    return [
      ...due.map((d) => {
        const w = working.get(plain(d.vehicle));
        return { id: d.ticketId, vehicle: d.vehicle, customer: d.customer, mobile: d.mobile, insurer: d.insurer || null, expiry: d.expiry || null, partner: partner ? null : d.partner,
          /** The work item to open: this year's when there is one, else the policy that is running out. */
          openId: (w?.id ?? d.ticketId) as string | null, handledBy: w?.assignedToName ?? null };
      }),
      ...calendar.filter((c) => !known.has(c.refId)).map((c) => {
        const [vehicle, ...customer] = c.title.replace('Renewal due: ', '').split(' — ');
        return { id: c.refId, vehicle, customer: customer.join(' — '), mobile: '', insurer: null, expiry: c.date, partner: null, openId: null, handledBy: null };
      }),
    ].sort((a, b) => (a.expiry ?? '9').localeCompare(b.expiry ?? '9'));
  }

  /** Ticks a follow-up off for today, or puts it back. */
  async setFollowUp(user: AuthUser, refId: string, done: boolean) {
    const day = todayIst();
    if (!done) await this.done.delete({ userId: user.id, refId, day });
    else {
      if (!(await this.followUps(user, day)).some((f) => f.id === refId)) throw new NotFoundException('This customer is no longer on the follow-up list.');
      await this.done.createQueryBuilder().insert().values({ userId: user.id, refId, day }).orIgnore().execute();
    }
    return { done };
  }
}
