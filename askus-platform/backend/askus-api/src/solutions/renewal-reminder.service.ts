import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, LessThanOrEqual, Like, Not, Repository } from 'typeorm';
import { User } from '../identity/identity.entities';
import { Meeting } from './calendar.entities';
import { LeadsNotifyService } from './leads-notify.service';
import { RenewalListService } from './renewal-list.service';
import { Role } from '../common/roles';
import { RENEWAL_NOTICE_DAYS, RENEWAL_PREFIX, renewalRef, renewalStates } from './renewal-calendar';

const DAY_MS = 86_400_000;
const IST_MS = 5.5 * 3_600_000;
const istDay = (d: Date) => new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);

/** Messages only go out between these hours (India time). */
const MORNING = 10;
const AFTERNOON = 16;
const NIGHT = 20;

/**
 * Which reminder is due at this moment, `left` days before a renewal; null when none is.
 * Every day from 30 days before, and on after the expiry until it is renewed. The last 3 days (and the day itself): morning and afternoon.
 */
export function reminderDue(left: number, now: Date): string | null {
  const hour = new Date(now.getTime() + IST_MS).getUTCHours();
  if (left > RENEWAL_NOTICE_DAYS || hour < MORNING || hour >= NIGHT) return null;
  const slot = left >= 0 && left <= 3 && hour >= AFTERNOON ? 2 : 1;
  return `${istDay(now)}#${slot}`;
}

/** Tells the owner of each renewal on the calendar by email, SMS and WhatsApp, on the schedule in reminderDue. */
@Injectable()
export class RenewalReminderService implements OnModuleInit {
  private readonly logger = new Logger('RenewalReminders');

  constructor(
    @InjectRepository(Meeting) private readonly meetings: Repository<Meeting>,
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly notify: LeadsNotifyService,
    private readonly lists: RenewalListService,
  ) {}

  onModuleInit() {
    const run = () => this.sendDue().catch((e) => this.logger.warn(`Reminder pass failed: ${(e as Error).message}`));
    setTimeout(run, 180_000).unref();
    setInterval(run, 30 * 60_000).unref();
  }

  async sendDue(now = new Date()): Promise<number> {
    const today = istDay(now);
    const from = new Date(`${today}T00:00:00+05:30`);
    const to = new Date(from.getTime() + (RENEWAL_NOTICE_DAYS + 1) * DAY_MS - 1);
    const entries = await this.meetings.find({ where: { externalId: Like(`${RENEWAL_PREFIX}%`), startTime: LessThanOrEqual(to) } });
    // Past its date, only what nobody has renewed yet.
    const states = await renewalStates(this.meetings.manager, entries.filter((m) => m.startTime < from).map(renewalRef));
    const due = entries.filter((m) => m.startTime >= from || states.get(renewalRef(m))?.open);
    // An Employee and a Super Admin already get these every day in the follow-up list.
    const listed = new Set(due.length ? (await this.lists.dueOn(today)).map((r) => `${RENEWAL_PREFIX}${r.ticketId}`) : []);
    let sent = 0;
    for (const m of due) {
      const date = istDay(m.startTime);
      const left = Math.round((Date.parse(date) - Date.parse(today)) / DAY_MS);
      const key = reminderDue(left, now);
      if (!key || m.lastReminder === key) continue;
      const owner = await this.users.findOneBy({ id: m.userId });
      if (!owner) continue;
      if ((owner.roles.includes(Role.Employee) || owner.roles.includes(Role.SuperAdmin)) && listed.has(m.externalId!)) continue;
      // Marked before sending, in one conditional update, so two servers never both send it.
      const claimed = await this.meetings.update(
        [{ id: m.id, lastReminder: IsNull() }, { id: m.id, lastReminder: Not(key) }] as never,
        { lastReminder: key },
      );
      if (!claimed.affected) continue;
      const when = left === 0 ? 'today' : left < 0 ? `${-left} day${left < -1 ? 's' : ''} ago, not renewed yet` : `in ${left} day${left > 1 ? 's' : ''}`;
      const text = `${m.title} on ${date.split('-').reverse().join('/')} (${when}). Please follow up with the customer. — AskUs`;
      const delivered = await this.notify.tellStaff({ email: owner.email, phone: owner.mobile }, `Renewal due ${when}`, text);
      // Nothing went out (no channel set up, or all failed): leave it to be tried again.
      if (delivered) sent += 1;
      else await this.meetings.update({ id: m.id }, { lastReminder: m.lastReminder });
    }
    return sent;
  }
}
