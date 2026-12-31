import { BadRequestException } from '@nestjs/common';
import { EntityManager, In, LessThanOrEqual, Like } from 'typeorm';
import { Role } from '../common/roles';
import { User } from '../identity/identity.entities';
import { Meeting, MeetingAttendee } from './calendar.entities';
import { plainVehicleNo } from './insurance-duplicates';
import { policyExpirySql } from './policy-expiry';

/** How long before a renewal date the reminder starts showing. */
export const RENEWAL_NOTICE_DAYS = 30;
export const RENEWAL_PREFIX = 'renewal:';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const todayIst = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** The next renewal date given at closing: a real day, after today. */
export function requireRenewalDate(input: unknown): string {
  const date = String(input ?? '');
  const real = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().startsWith(date);
  if (!real || date <= todayIst()) throw new BadRequestException('Before closing, enter the next renewal date (a future date).');
  return date;
}

/** Puts the renewal on the calendar of the person looking after it, replacing an earlier entry for the same work. */
export async function addRenewalToCalendar(m: EntityManager, entry: { refId: string; ownerId: string | null | undefined; actorId: string; date: string; title: string }) {
  const meetings = m.getRepository(Meeting);
  const externalId = `${RENEWAL_PREFIX}${entry.refId}`;
  await meetings.delete({ externalId });
  // Renewing the same vehicle and customer ends the old year's entry, so its reminders stop.
  await meetings.delete({ externalId: Like(`${RENEWAL_PREFIX}%`), title: entry.title.slice(0, 300) });
  const start = new Date(`${entry.date}T10:00:00+05:30`);
  await meetings.save(meetings.create({
    userId: entry.ownerId && UUID.test(entry.ownerId) ? entry.ownerId : entry.actorId,
    title: entry.title.slice(0, 300), startTime: start, endTime: new Date(start.getTime() + 30 * 60_000),
    source: 'manual', visibilityScope: 'team', provider: null, externalId, createdBy: entry.actorId, meetingLink: null, recurrenceId: null,
  }));
}

export const RENEWAL_START_PREFIX = 'renewal-start:';

/** The customer is not renewing: this work item's reminders go, and the one from last year's policy (`dueTitle`). */
export async function removeRenewalFromCalendar(m: EntityManager, refId: string, dueTitle: string) {
  const meetings = m.getRepository(Meeting);
  await meetings.delete({ externalId: In([`${RENEWAL_PREFIX}${refId}`, `${RENEWAL_START_PREFIX}${refId}`]) });
  await meetings.delete({ externalId: Like(`${RENEWAL_PREFIX}%`), title: dueTitle.slice(0, 300) });
}

/** The day the renewal work should begin: one notice period before the expiry, or today if that day has already gone. */
export function renewalStartDate(expiry: string, today = todayIst()): string {
  const d = new Date(`${expiry}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - RENEWAL_NOTICE_DAYS);
  const start = d.toISOString().slice(0, 10);
  return start < today ? today : start;
}

/**
 * A calendar entry one month before the policy expires, so the renewal is started in time. It is separate from the
 * "renewal due" entry on the expiry date (which feeds the renewals reminder list), and replaces its own earlier entry.
 */
export async function addRenewalStartToCalendar(m: EntityManager, entry: { refId: string; ownerId: string | null | undefined; actorId: string; expiry: string; title: string }) {
  const meetings = m.getRepository(Meeting);
  const externalId = `${RENEWAL_START_PREFIX}${entry.refId}`;
  await meetings.delete({ externalId });
  const start = new Date(`${renewalStartDate(entry.expiry)}T10:00:00+05:30`);
  await meetings.save(meetings.create({
    userId: entry.ownerId && UUID.test(entry.ownerId) ? entry.ownerId : entry.actorId,
    title: entry.title.slice(0, 300), startTime: start, endTime: new Date(start.getTime() + 30 * 60_000),
    source: 'manual', visibilityScope: 'team', provider: null, externalId, createdBy: entry.actorId, meetingLink: null, recurrenceId: null,
  }));
}

/** Without a policy expiry date to go by, the follow-up starts this many months after the work item was resolved. It runs every day until the customer renews. */
export const FOLLOW_UP_AFTER_MONTHS = 11;
export const RENEWAL_PARTNER_PREFIX = 'renewal-partner:';

/** The same day of the month, `months` later; the last day when that month is shorter. */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}
export const istDate = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/**
 * Once an insurance work item is resolved: an entry one month before the policy expires, whatever day the work was resolved,
 * on the calendar of every Employee and of whoever looks after it, and a separate one for the Askus Partner who referred the customer, so neither sees the other's name.
 * It takes the place of the "Start renewal" entry made while the work was still open.
 */
export async function addFollowUpToCalendar(m: EntityManager, entry: { refId: string; ownerId: string | null | undefined; actorId: string; partnerId: string | null | undefined; expiry: string; title: string }) {
  const meetings = m.getRepository(Meeting);
  const old = await meetings.find({ where: { externalId: In([`${RENEWAL_START_PREFIX}${entry.refId}`, `${RENEWAL_PARTNER_PREFIX}${entry.refId}`]) } });
  if (old.length) {
    await m.getRepository(MeetingAttendee).delete({ meetingId: In(old.map((x) => x.id)) });
    await meetings.remove(old);
  }
  const start = new Date(`${renewalStartDate(entry.expiry)}T10:00:00+05:30`);
  const make = (userId: string, prefix: string) => meetings.save(meetings.create({
    userId, title: entry.title.slice(0, 300), startTime: start, endTime: new Date(start.getTime() + 30 * 60_000),
    source: 'manual', visibilityScope: 'team', provider: null, externalId: `${prefix}${entry.refId}`, createdBy: entry.actorId, meetingLink: null, recurrenceId: null,
  }));
  const owner = entry.ownerId && UUID.test(entry.ownerId) ? entry.ownerId : entry.actorId;
  const staff = (await m.getRepository(User).find({ where: { isActive: true, roles: Like(`%${Role.Employee}%`) as never } })).filter((u) => u.roles.includes(Role.Employee) && u.id !== owner);
  const shared = await make(owner, RENEWAL_START_PREFIX);
  const attendees = m.getRepository(MeetingAttendee);
  await attendees.save(staff.map((u) => attendees.create({ meetingId: shared.id, employeeId: u.id, email: null, name: u.fullName ?? 'Employee' })));
  if (entry.partnerId) await make(entry.partnerId, RENEWAL_PARTNER_PREFIX);
}

/** Follow-up entries are stored once and shown on every day from their start until the renewal is done. */
export const isDailyRenewal = (m: Pick<Meeting, 'externalId'>) => !!m.externalId && [RENEWAL_START_PREFIX, RENEWAL_PARTNER_PREFIX].some((p) => m.externalId!.startsWith(p));
/** The work item a renewal entry is about. */
export const renewalRef = (m: Pick<Meeting, 'externalId'>) => m.externalId?.split(':')[1] ?? '';

/** SQL: the later insurance work items of `t`'s vehicle that are finished. One of them means `t` was renewed, or the customer said no. */
export const FINISHED_LATER = `FROM solutions.tickets n WHERE n.deleted_at IS NULL AND n.is_draft = false AND n.ticket_type = 'Insurance' AND n.status IN ('Resolved','Closed','Lost')
  AND n.created_at > t.created_at AND ${plainVehicleNo('t.vehicle_reg_no')} <> '' AND ${plainVehicleNo('n.vehicle_reg_no')} = ${plainVehicleNo('t.vehicle_reg_no')}`;

export interface RenewalState {
  /** When the renewal was finished (or the customer said no); null while it is not. */
  doneOn: string | null;
  /** Still to be renewed. False too when nothing could ever tell that it was: no vehicle number, a cancelled policy, a deleted work item. */
  open: boolean;
  expiry: string;
}
/** How far the renewal of each of these work items has got. A deleted one is left out. */
export async function renewalStates(m: EntityManager, ticketIds: string[]): Promise<Map<string, RenewalState>> {
  const ids = [...new Set(ticketIds.filter((id) => UUID.test(id)))];
  if (!ids.length) return new Map();
  const rows: { id: string; expiry: string; done: Date | null; trackable: boolean }[] = await m.query(
    `SELECT t.id, ${policyExpirySql('t')} AS expiry, (SELECT MIN(COALESCE(n.resolved_at, n.closed_at, n.updated_at)) ${FINISHED_LATER}) AS done,
       (${plainVehicleNo('t.vehicle_reg_no')} <> '' AND t.status <> 'Lost' AND COALESCE(t.policy ->> 'insuranceStatus', '') <> 'Cancelled') AS trackable
     FROM solutions.tickets t WHERE t.deleted_at IS NULL AND t.id = ANY($1::uuid[])`, [ids]);
  return new Map(rows.map((r) => [r.id, { doneOn: r.done ? istDate(new Date(r.done)) : null, open: r.trackable && !r.done, expiry: r.expiry }]));
}

/** The last day a follow-up entry shows: up to the expiry, and on past it to today while nobody has renewed; the day before it was renewed. */
export function followUpEnds(start: string, state: RenewalState | undefined, today = todayIst()): string {
  if (!state) return start;
  let last = state.open && today > state.expiry ? today : state.expiry;
  if (state.doneOn) {
    const before = new Date(Date.parse(state.doneOn) - 86_400_000).toISOString().slice(0, 10);
    if (before < last) last = before;
  }
  return last < start ? start : last;
}

/** This person's renewals (everyone's for a Super Admin, `all`) falling due within the notice period, and those already expired that nobody has renewed, soonest first. */
export async function renewalsDue(m: EntityManager, userId: string, all = false) {
  const from = new Date(`${todayIst()}T00:00:00+05:30`);
  const to = new Date(from.getTime() + (RENEWAL_NOTICE_DAYS + 1) * 86_400_000 - 1);
  const rows = await m.getRepository(Meeting).find({ where: { ...(all ? {} : { userId }), externalId: Like(`${RENEWAL_PREFIX}%`), startTime: LessThanOrEqual(to) }, order: { startTime: 'ASC' } });
  const past = rows.filter((r) => r.startTime < from);
  const states = await renewalStates(m, past.map(renewalRef));
  return rows.filter((r) => r.startTime >= from || states.get(renewalRef(r))?.open).map((r) => ({ id: r.id, refId: renewalRef(r), title: r.title, date: new Date(r.startTime.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10) }));
}
