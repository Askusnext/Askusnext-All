import { BadRequestException } from '@nestjs/common';
import { Between, EntityManager, Like } from 'typeorm';
import { Meeting } from './calendar.entities';

/** How long before a renewal date the reminder starts showing. */
export const RENEWAL_NOTICE_DAYS = 30;
export const RENEWAL_PREFIX = 'renewal:';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const today = () => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** The next renewal date given at closing: a real day, after today. */
export function requireRenewalDate(input: unknown): string {
  const date = String(input ?? '');
  const real = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().startsWith(date);
  if (!real || date <= today()) throw new BadRequestException('Before closing, enter the next renewal date (a future date).');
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

/** This person's renewals falling due within the notice period, soonest first. */
export async function renewalsDue(m: EntityManager, userId: string) {
  const from = new Date(`${today()}T00:00:00+05:30`);
  const to = new Date(from.getTime() + (RENEWAL_NOTICE_DAYS + 1) * 86_400_000 - 1);
  const rows = await m.getRepository(Meeting).find({ where: { userId, externalId: Like(`${RENEWAL_PREFIX}%`), startTime: Between(from, to) }, order: { startTime: 'ASC' } });
  return rows.map((r) => ({ id: r.id, title: r.title, date: new Date(r.startTime.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10) }));
}
