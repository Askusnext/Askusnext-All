import { BadRequestException } from '@nestjs/common';
import { Between, EntityManager, In, Like } from 'typeorm';
import { Role } from '../common/roles';
import { User } from '../identity/identity.entities';
import { Meeting, MeetingAttendee } from './calendar.entities';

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

/** Without a policy expiry date to go by, the follow-up starts this many months after the work item was resolved. It runs every day for one month. */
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

/** This person's renewals falling due within the notice period, soonest first. */
export async function renewalsDue(m: EntityManager, userId: string) {
  const from = new Date(`${todayIst()}T00:00:00+05:30`);
  const to = new Date(from.getTime() + (RENEWAL_NOTICE_DAYS + 1) * 86_400_000 - 1);
  const rows = await m.getRepository(Meeting).find({ where: { userId, externalId: Like(`${RENEWAL_PREFIX}%`), startTime: Between(from, to) }, order: { startTime: 'ASC' } });
  return rows.map((r) => ({ id: r.id, title: r.title, date: new Date(r.startTime.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10) }));
}
