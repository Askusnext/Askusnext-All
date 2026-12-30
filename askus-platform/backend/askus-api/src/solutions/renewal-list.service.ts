import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Like, Repository } from 'typeorm';
import { Role } from '../common/roles';
import { User } from '../identity/identity.entities';
import { RenewalListSend } from './calendar.entities';
import { plainVehicleNo } from './insurance-duplicates';
import { LeadsNotifyService } from './leads-notify.service';
import { policyExpiry, policyExpirySql } from './policy-expiry';
import { FINISHED_LATER, FOLLOW_UP_AFTER_MONTHS, istDate, RENEWAL_NOTICE_DAYS } from './renewal-calendar';
import { Ticket } from './solutions.entities';

/** The list goes out from this hour, and is not started after the second one (India time). */
const FROM_HOUR = 10;
const TO_HOUR = 20;
/** Between two people, so the email provider's per-second limit is not hit. */
const pauseMs = () => Number(process.env.RENEWAL_LIST_PAUSE_MS ?? 700);

export interface RenewalListItem { ticketId: string; vehicle: string; customer: string; mobile: string; insurer: string; expiry: string; partnerId: string | null; partner: string | null }

const dmy = (d: string) => (d ? d.split('-').reverse().join('/') : '-');
const line = (r: RenewalListItem) => `${r.vehicle}, ${r.customer}, ${r.mobile}`;

/** As many renewals as fit in `max` characters, on one line (WhatsApp refuses line breaks), saying how many more there are. */
export function shortList(items: RenewalListItem[], max: number): string {
  const head = `AskUs: ${items.length} renewal${items.length > 1 ? 's' : ''} to follow up today. `;
  for (let n = items.length; n > 0; n -= 1) {
    const text = head + items.slice(0, n).map((r, i) => `${i + 1}) ${line(r)}`).join('; ') + (n < items.length ? `; +${items.length - n} more in your email` : '');
    if (text.length <= max) return text;
  }
  return `${head}See your email for the list.`.slice(0, max);
}

export const fullList = (items: RenewalListItem[], day: string) => [
  `Renewals to follow up on ${dmy(day)}: ${items.length}`, '',
  ...items.map((r, i) => `${i + 1}. ${line(r)}\n   ${r.insurer || 'Insurer not recorded'}, policy ${r.expiry && r.expiry < day ? 'EXPIRED' : 'expires'} ${dmy(r.expiry)}${r.partner ? `, referred by ${r.partner}` : ''}`), '',
  'Please call these customers about renewing their insurance. You will get this list every day until they renew, or their renewal work item is marked Lost / Not interested.', '— AskUs',
].join('\n');

/**
 * Every day, from one month before the policy expires until they renew or say no, the insurance customers who have not renewed
 * with us (from eleven months after resolving, for older work items without an expiry date):
 * the whole list to every Employee and Super Admin, and to each Askus Partner only the customers they referred. By email, SMS and WhatsApp.
 */
@Injectable()
export class RenewalListService implements OnModuleInit {
  private readonly logger = new Logger('RenewalList');

  constructor(
    @InjectRepository(Ticket) private readonly tickets: Repository<Ticket>,
    @InjectRepository(User) private readonly users: Repository<User>,
    @InjectRepository(RenewalListSend) private readonly sends: Repository<RenewalListSend>,
    private readonly notify: LeadsNotifyService,
  ) {}

  onModuleInit() {
    const run = () => this.sendToday().catch((e) => this.logger.warn(`Renewal list failed: ${(e as Error).message}`));
    setTimeout(run, 200_000).unref();
    setInterval(run, 30 * 60_000).unref();
  }

  async dueOn(day: string): Promise<RenewalListItem[]> {
    const expiry = policyExpirySql('t');
    const resolved = `((COALESCE(t.resolved_at, t.closed_at) AT TIME ZONE 'Asia/Kolkata')::date + make_interval(months => :after))::date`;
    const from = `(CASE WHEN ${expiry} ~ '^\\d{4}-\\d{2}-\\d{2}$' THEN ${expiry}::date - ${RENEWAL_NOTICE_DAYS} ELSE ${resolved} END)`;
    const rows = await this.tickets.createQueryBuilder('t')
      .where(`t.ticketType = 'Insurance' AND t.isDraft = false AND t.status IN ('Resolved','Closed')`)
      // Without a vehicle number nothing can tell that they renewed, so those stop after the month.
      .andWhere(`:day::date >= ${from} AND (${plainVehicleNo('t.vehicle_reg_no')} <> '' OR :day::date < (${from} + interval '1 month')::date)
        AND COALESCE(t.policy ->> 'insuranceStatus', '') <> 'Cancelled'`, { day, after: FOLLOW_UP_AFTER_MONTHS })
      // Renewed, or not interested: a later insurance work item of the same vehicle is finished too.
      .andWhere(`NOT EXISTS (SELECT 1 ${FINISHED_LATER})`)
      .orderBy('COALESCE(t.resolved_at, t.closed_at)', 'ASC').getMany();
    return rows.map((t) => ({
      ticketId: t.id, vehicle: t.vehicleRegNo || t.ticketNumber, customer: t.customerName, mobile: t.customerMobile,
      insurer: t.newPolicy?.insurer ?? t.policy?.insurer ?? '', expiry: policyExpiry(t), partnerId: t.referredById, partner: t.referredByName,
    }));
  }

  /** Sends today's list to whoever has not had it yet. Returns how many people it reached. */
  async sendToday(now = new Date()): Promise<number> {
    const hour = new Date(now.getTime() + 5.5 * 3_600_000).getUTCHours();
    if (hour < FROM_HOUR || hour >= TO_HOUR) return 0;
    const day = istDate(now);
    const all = await this.dueOn(day);
    if (!all.length) return 0;
    let reached = 0;
    for (const u of await this.users.find({ where: [Role.SuperAdmin, Role.Employee, Role.Agent].map((r) => ({ isActive: true, roles: Like(`%${r}%`) as never })), order: { createdAt: 'ASC' } })) {
      const items = u.roles.includes(Role.Employee) || u.roles.includes(Role.SuperAdmin) ? all : u.roles.includes(Role.Agent) ? all.filter((r) => r.partnerId === u.id) : [];
      if (!items.length || (!u.email && !u.mobile)) continue;
      // Claimed before sending: the unique day per person keeps two servers from both sending it.
      const claim = await this.sends.createQueryBuilder().insert().values({ userId: u.id, day, items: items.length }).orIgnore().returning('id').execute();
      const id = (claim.raw as { id: string }[])[0]?.id;
      if (!id) continue;
      const out = await this.notify.sendList({ email: u.email, phone: u.mobile }, `Renewals to follow up today: ${items.length}`, fullList(items, day), { sms: shortList(items, 450), whatsapp: shortList(items, 900) });
      const states = Object.values(out);
      if (states.includes('sent')) reached += 1;
      // Nothing got through but something failed: tried again on the next pass.
      if (!states.includes('sent') && states.includes('failed')) await this.sends.delete({ id });
      else await this.sends.update({ id }, { result: Object.entries(out).map(([k, v]) => `${k}: ${v}`).join(', ') });
      if (pauseMs()) await new Promise((r) => setTimeout(r, pauseMs()));
    }
    this.logger.log(`Renewal list for ${day}: ${all.length} renewals, reached ${reached} people`);
    return reached;
  }
}
