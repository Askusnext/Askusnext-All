import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Db, Row, shopScope } from './common/db';
import { Queue } from './common/queue';
import { Storage } from './common/storage';
import { addDays, niceDay, rupees, todayIST } from './common/util';
import { Ctx, allowed } from './access';
import { CoreService, DUE_ON, PARTY_SELECT } from './core.service';
import { fullExport, reportPdf, reportXlsx } from './documents';
import { ExportDto, ReminderRuleDto } from './dto';
import { MessagingService, SendError } from './messaging.service';
import { PlansService } from './plans.service';
import { PushService } from './push.service';
import { BackupService } from './backup.service';
import { REPORTS, ReportsService } from './reports.service';
import { UpcomingService } from './upcoming.service';
import { BillRepeatsService } from './bill-repeats.service';
import { BACKUP, XLSX } from './common/send';

const MAX_TRIES = 4;
const hourIST = (now: Date) => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' }).format(now));
const dayIST = (now: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);

/**
 * Runs queued work and the daily schedule. It lives inside the API. Any number of copies can run: a job is locked while one
 * has it. KHATA_WORKER=off stops it on one server, for when a second server does this work.
 */
@Injectable()
export class JobsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('Jobs');
  private timer?: NodeJS.Timeout;
  private busy = false;
  private lastTick = 0;
  constructor(private readonly db: Db, private readonly queue: Queue, private readonly core: CoreService, private readonly reports: ReportsService, private readonly messaging: MessagingService, private readonly plans: PlansService, private readonly storage: Storage, private readonly push: PushService, private readonly upcoming: UpcomingService, private readonly backup: BackupService, private readonly repeats: BillRepeatsService) {}

  onModuleInit() { if (process.env.KHATA_WORKER !== 'off') this.timer = setInterval(() => void this.beat(), 5000); }
  onModuleDestroy() { clearInterval(this.timer); }

  private async beat() {
    if (this.busy) return;
    this.busy = true;
    try {
      if (Date.now() - this.lastTick > 60_000) { this.lastTick = Date.now(); await this.schedule(); }
      await this.drain();
    } catch (e) { this.logger.error(`Background work stopped: ${(e as Error).message}`); } finally { this.busy = false; }
  }
  async drain() { while (await this.runOne()) { /* until nothing is waiting */ } }

  /** Queues what is due today. Each job has a key for its day, so asking again changes nothing. */
  async schedule(now = new Date()) {
    const day = dayIST(now), hour = hourIST(now);
    const add = (kind: string, from: string, args: unknown[]) => this.db.q(`INSERT INTO khata.jobs (business_id, kind, payload, dedupe_key) SELECT x.id, '${kind}', jsonb_build_object('day', $1::text), '${kind}:'||x.id||':'||$1 FROM (${from}) x
      WHERE NOT EXISTS (SELECT 1 FROM khata.jobs j WHERE j.dedupe_key='${kind}:'||x.id||':'||$1) ON CONFLICT (dedupe_key) DO NOTHING`, args);
    // Only between 9 in the morning and 8 at night. A rule switched on after its hour starts the next day.
    if (hour >= 9 && hour < 20) await add('remind', `SELECT b.id FROM khata.reminder_rules r JOIN khata.businesses b ON b.id=r.business_id WHERE r.enabled AND r.send_hour<=$2 AND b.deleted_at IS NULL AND r.updated_at < ($1::date + make_interval(hours => r.send_hour)) AT TIME ZONE 'Asia/Kolkata'`, [day, hour]);
    if (hour >= 21) await add('summary', `SELECT b.id FROM khata.businesses b WHERE b.daily_summary AND b.deleted_at IS NULL AND EXISTS (SELECT 1 FROM khata.activity a WHERE a.business_id=b.id AND a.created_at >= $1::date::timestamp AT TIME ZONE 'Asia/Kolkata')`, [day]);
    if (hour >= 6) await add('repeat', `SELECT r.business_id AS id FROM khata.repeats r JOIN khata.businesses b ON b.id=r.business_id WHERE r.auto AND r.ended_at IS NULL AND r.next_on<=$1::date AND b.deleted_at IS NULL GROUP BY 1`, [day]);
    if (hour >= 6) await add('monthly-bills', `SELECT r.business_id AS id FROM khata.bill_repeats r JOIN khata.businesses b ON b.id=r.business_id WHERE r.ended_at IS NULL AND ((r.auto AND r.next_on<=$1::date) OR r.next_on=$1::date) AND b.deleted_at IS NULL GROUP BY 1`, [day]);
    if (hour >= 9) {
      await add('topay', `SELECT b.id FROM khata.businesses b WHERE b.deleted_at IS NULL AND b.id IN (SELECT business_id FROM khata.repeats WHERE NOT auto AND ended_at IS NULL AND next_on=$1::date UNION SELECT business_id FROM khata.planned_payments WHERE due_on=$1::date AND paid_at IS NULL AND cancelled_at IS NULL)`, [day]);
      // News of last week from Monday, and of last month from the 1st. A few days are left in case the server was off.
      const busy = (days: string) => `EXISTS (SELECT 1 FROM khata.activity a WHERE a.business_id=b.id AND a.created_at >= ($1::date - ${days})::timestamp AT TIME ZONE 'Asia/Kolkata' AND a.created_at < $1::date::timestamp AT TIME ZONE 'Asia/Kolkata')`;
      const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7, first = `${day.slice(0, 7)}-01`;
      if (weekday < 3) await add('weekly', `SELECT b.id FROM khata.businesses b WHERE b.weekly_summary AND b.deleted_at IS NULL AND ${busy(`interval '7 days'`)}`, [addDays(day, -weekday)]);
      if (Number(day.slice(8)) <= 5) await add('monthly', `SELECT b.id FROM khata.businesses b WHERE b.monthly_report AND b.deleted_at IS NULL AND ${busy(`interval '1 month'`)}`, [first]);
    }
    if (hour >= 3) await this.queue.add('cleanup', {}, { key: `cleanup:${day}` });
  }

  /** Takes one waiting job. A job left half done by a crash is taken again after ten minutes. */
  async runOne(): Promise<boolean> {
    const job = await this.db.one(`UPDATE khata.jobs SET status='RUNNING', attempts=attempts+1, locked_at=now() WHERE id=(SELECT id FROM khata.jobs WHERE (status='QUEUED' AND run_at<=now()) OR (status='RUNNING' AND locked_at < now()-interval '10 minutes')
      ORDER BY run_at, id FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING *`);
    if (!job) return false;
    const work = () => this.handle(job);
    try {
      if (job.attempts > MAX_TRIES) throw new Error('Stopped after too many tries');
      // Finding the phones to send to is not something a shop's own queries may do, so that job runs outside the shop.
      await (job.businessId && !['push', 'ticket'].includes(job.kind) ? shopScope.run(job.businessId, work) : work());
      await this.db.q(`UPDATE khata.jobs SET status='DONE', last_error=NULL WHERE id=$1`, [job.id]);
    } catch (e) {
      const last = job.attempts >= MAX_TRIES || (e instanceof SendError && !e.retry);
      this.logger.error(`Job ${job.kind} ${job.id} failed${last ? ' for good' : ''}: ${(e as Error).message}`);
      await this.db.q(`UPDATE khata.jobs SET status=$2, last_error=$3, run_at=now()+make_interval(secs => $4) WHERE id=$1`, [job.id, last ? 'FAILED' : 'QUEUED', (e as Error).message.slice(0, 300), 30 * 4 ** (job.attempts - 1)]);
      if (last) await this.gaveUp(job, (e as Error).message);
    }
    return true;
  }
  private handle(job: Row): Promise<void> {
    if (job.kind === 'remind') return this.remind(job.businessId, job.payload.day);
    if (job.kind === 'send') return this.send(job.payload.id);
    if (job.kind === 'summary') return this.summary(job.businessId, job.payload.day);
    if (job.kind === 'repeat') return this.upcoming.addDue(job.businessId, job.payload.day);
    if (job.kind === 'monthly-bills') return this.repeats.makeDue(job.businessId, job.payload.day);
    if (job.kind === 'topay') return this.upcoming.tellToday(job.businessId, job.payload.day);
    if (job.kind === 'weekly') return this.weekly(job.businessId, job.payload.day);
    if (job.kind === 'monthly') return this.monthly(job.businessId, job.payload.day);
    if (job.kind === 'export') return this.export(job.businessId, job.payload.id);
    if (job.kind === 'push') return this.push.send(job.payload.id);
    if (job.kind === 'ticket') return this.push.ticket(job.payload.id);
    if (job.kind === 'cleanup') return this.cleanup();
    throw new Error(`Unknown job ${job.kind}`);
  }
  private async gaveUp(job: Row, why: string) {
    if (job.kind === 'send') await this.db.q(`UPDATE khata.reminders SET status='FAILED', error=$2, updated_at=now() WHERE id=$1 AND status='QUEUED'`, [job.payload.id, why.slice(0, 200)]);
    if (job.kind === 'export') await this.db.q(`UPDATE khata.exports SET status='FAILED' WHERE id=$1`, [job.payload.id]);
  }

  // ── Reminders ──
  private async remind(bid: string, day: string) {
    const rule = await this.db.one(`SELECT * FROM khata.reminder_rules WHERE business_id=$1 AND enabled`, [bid]);
    if (!rule) return;
    const due = await this.db.q(`${PARTY_SELECT} AND p.type='CUSTOMER' AND p.archived_at IS NULL AND p.auto_remind AND p.balance_paise>0 AND p.mobile IS NOT NULL
      AND (($3 AND ${DUE_ON}=$2::date) OR ${DUE_ON}-$4::int=$2::date OR (${DUE_ON}<$2::date AND ($2::date-${DUE_ON})%$5::int=0))
      AND NOT EXISTS (SELECT 1 FROM khata.reminders r WHERE r.party_id=p.id AND r.created_at >= $2::date::timestamp AT TIME ZONE 'Asia/Kolkata') ORDER BY p.balance_paise DESC LIMIT 2000`, [bid, day, rule.onDue, rule.beforeDays, rule.repeatDays]);
    let room = this.messaging.ready() ? await this.plans.remindersLeft(bid) : 0;
    let waiting = 0;
    for (const p of due) {
      const auto = room > 0;
      await this.db.tx(async (m) => {
        const [r] = await this.db.q(`INSERT INTO khata.reminders (business_id, party_id, channel, balance_paise, status, for_day) VALUES ($1,$2,'WHATSAPP',$3,$4,$5) ON CONFLICT (party_id, for_day) DO NOTHING RETURNING id`, [bid, p.id, p.balancePaise, auto ? 'QUEUED' : 'READY', day], m);
        if (!r) return;
        if (auto) { room--; await this.queue.add('send', { id: r.id }, { bid, key: `send:${r.id}` }, m); } else waiting++;
      });
    }
    if (waiting) await this.queue.notify(bid, { kind: 'REMIND', permission: 'shop', title: `${waiting} ${waiting === 1 ? 'reminder is' : 'reminders are'} ready to send`, body: 'Open the list and send each one from your phone.', link: '/app/reminders' });
  }
  private async send(id: string) {
    const r = await this.db.one(`SELECT r.status, p.name, p.mobile, p.balance_paise, p.share_token, b.name AS shop_name FROM khata.reminders r JOIN khata.parties p ON p.id=r.party_id JOIN khata.businesses b ON b.id=r.business_id WHERE r.id=$1`, [id]);
    if (r?.status !== 'QUEUED') return;
    if (r.balancePaise <= 0 || !r.mobile) throw new SendError('Nothing is due any more', false);
    const providerId = await this.messaging.sendReminder(r.mobile, [r.name, rupees(r.balancePaise), r.shopName], r.shareToken);
    await this.db.q(`UPDATE khata.reminders SET status='SENT', provider_id=$2, balance_paise=$3, updated_at=now() WHERE id=$1`, [id, providerId, r.balancePaise]);
  }
  async rule(c: Ctx) {
    const r = await this.db.one(`SELECT enabled, before_days, on_due, repeat_days, send_hour FROM khata.reminder_rules WHERE business_id=$1`, [c.bid]);
    return { ...(r ?? { enabled: false, beforeDays: null, onDue: true, repeatDays: 7, sendHour: 10 }), sendsItself: this.messaging.ready() };
  }
  async saveRule(c: Ctx, d: ReminderRuleDto) {
    await this.db.q(`INSERT INTO khata.reminder_rules (business_id, enabled, before_days, on_due, repeat_days, send_hour) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (business_id) DO UPDATE SET enabled=$2, before_days=$3, on_due=$4, repeat_days=$5, send_hour=$6, updated_at=now()`, [c.bid, d.enabled, d.beforeDays ?? null, d.onDue, d.repeatDays ?? null, d.sendHour]);
    await this.core.log(c, 'remind.rule', `Automatic reminders ${d.enabled ? 'on' : 'off'}`);
    return this.rule(c);
  }
  /** Waiting ones first, each with its message and link. */
  async reminders(c: Ctx) {
    const shop = (await this.db.one(`SELECT name, upi_id, message_lang FROM khata.businesses WHERE id=$1`, [c.bid]))!;
    const rows = await this.db.q(`SELECT r.id, r.status, r.channel, r.error, r.created_at, r.for_day IS NOT NULL AS automatic, r.balance_paise AS asked_paise, p.id AS party_id, p.name, p.mobile, p.share_token, p.balance_paise, ${DUE_ON} AS due_date FROM khata.reminders r JOIN khata.parties p ON p.id=r.party_id
      WHERE r.business_id=$1 AND (r.status<>'READY' OR p.balance_paise>0) ORDER BY (r.status IN ('READY','FAILED')) DESC, r.created_at DESC LIMIT 200`, [c.bid]);
    return rows.map(({ shareToken, ...r }) => ({ ...r, ...(['READY', 'FAILED'].includes(r.status) ? this.core.reminder(shop, { ...r, shareToken }, 'WHATSAPP') : {}) }));
  }
  async opened(c: Ctx, id: string) {
    const [r] = await this.db.q(`UPDATE khata.reminders SET status='OPENED', created_by=$3, updated_at=now() WHERE business_id=$1 AND id=$2 AND status IN ('READY','FAILED') RETURNING id`, [c.bid, id, c.uid]);
    if (!r) throw new NotFoundException('Reminder not found');
  }

  // ── Daily summary ──
  private async summary(bid: string, day: string) {
    const s = (await this.db.one(`SELECT
      (SELECT COALESCE(sum(CASE type WHEN 'SALE' THEN total_paise ELSE -total_paise END),0)::bigint FROM khata.bills WHERE business_id=$1 AND bill_date=$2 AND cancelled_at IS NULL AND type IN ('SALE','SALE_RETURN')) AS sales_paise,
      (SELECT COALESCE(sum(amount_paise),0)::bigint FROM khata.cash_entries WHERE business_id=$1 AND entry_date=$2 AND voided_at IS NULL AND direction='IN') AS in_paise,
      (SELECT COALESCE(sum(amount_paise),0)::bigint FROM khata.cash_entries WHERE business_id=$1 AND entry_date=$2 AND voided_at IS NULL AND direction='OUT') AS out_paise,
      (SELECT count(*) FROM khata.parties p WHERE business_id=$1 AND archived_at IS NULL AND type='CUSTOMER' AND balance_paise>0 AND ${DUE_ON}=$3) AS due_count,
      (SELECT count(*) FROM khata.items WHERE business_id=$1 AND archived_at IS NULL AND kind='PRODUCT' AND low_stock_milli>0 AND stock_milli<=low_stock_milli) AS low_count`, [bid, day, addDays(day, 1)]))!;
    const extra = [s.dueCount && `${s.dueCount} ${s.dueCount === 1 ? 'customer is' : 'customers are'} due tomorrow.`, s.lowCount && `${s.lowCount} ${s.lowCount === 1 ? 'item is' : 'items are'} low.`].filter(Boolean).join(' ');
    await this.queue.notify(bid, { kind: 'SUMMARY', permission: 'reports', title: `${niceDay(day)}: sales ${rupees(s.salesPaise)}`, body: `Money in ${rupees(s.inPaise)}, money out ${rupees(s.outPaise)}. ${extra}`.trim(), link: '/app/insights' });
  }

  // ── Last week and last month ──
  private async weekly(bid: string, monday: string) {
    const from = addDays(monday, -7), to = addDays(monday, -1);
    const [now, best, due] = await Promise.all([
      this.reports.figures(bid, from, to),
      this.reports.bestSeller(bid, from, to),
      this.db.one(`SELECT count(*) AS n_count FROM khata.parties p WHERE business_id=$1 AND archived_at IS NULL AND type='CUSTOMER' AND balance_paise>0 AND ${DUE_ON} BETWEEN $2 AND $3`, [bid, monday, addDays(monday, 6)]),
    ]);
    const before = await this.reports.figures(bid, addDays(from, -7), addDays(to, -7));
    const change = before.salesPaise > 0 ? Math.round(((now.salesPaise - before.salesPaise) / before.salesPaise) * 100) : null;
    const body = [change === null ? '' : change === 0 ? 'The same as the week before.' : `${Math.abs(change)}% ${change > 0 ? 'more' : 'less'} than the week before.`, `Money in ${rupees(now.inPaise)}, money out ${rupees(now.outPaise)}.`, best && `Best seller: ${best}.`, due!.nCount && `${due!.nCount} ${due!.nCount === 1 ? 'customer is' : 'customers are'} due this week.`].filter(Boolean).join(' ');
    await this.queue.notify(bid, { kind: 'SUMMARY', permission: 'reports', title: `Last week: sales ${rupees(now.salesPaise)}`, body, link: `/app/insights?from=${from}&to=${to}` });
  }
  /** Only the news. The report itself is made when someone opens it, so nothing has to be stored for shops that never look. */
  private async monthly(bid: string, first: string) {
    const to = addDays(first, -1), from = `${to.slice(0, 7)}-01`;
    const f = await this.reports.figures(bid, from, to);
    const net = f.salesPaise - f.taxPaise - f.costPaise - f.expensePaise;
    const month = new Date(`${from}T00:00:00Z`).toLocaleDateString('en-IN', { month: 'long', timeZone: 'UTC' });
    await this.queue.notify(bid, { kind: 'SUMMARY', permission: 'reports', title: `Your ${month} report is ready`, body: `Sales ${rupees(f.salesPaise)}, expenses ${rupees(f.expensePaise)}, ${net < 0 ? 'net loss' : 'net profit'} ${rupees(Math.abs(net))}.`, link: `/app/reports?r=month&from=${from}&to=${to}` });
  }

  // ── Notifications ──
  async notifications(c: Ctx) {
    const rows = await this.db.q(`SELECT n.id, n.kind, n.title, n.body, n.link, n.created_at, n.id > m.seen_notification_id AS unread FROM khata.notifications n JOIN khata.members m ON m.business_id=n.business_id AND m.user_id=$2 WHERE n.business_id=$1 AND (n.user_id=$2 OR (n.user_id IS NULL AND n.permission=ANY($3))) ORDER BY n.id DESC LIMIT 50`, [c.bid, c.uid, c.can]);
    return { unread: rows.filter((r) => r.unread).length, rows };
  }
  async seen(c: Ctx) {
    await this.db.q(`UPDATE khata.members SET seen_notification_id=COALESCE((SELECT max(id) FROM khata.notifications WHERE business_id=$1),0) WHERE business_id=$1 AND user_id=$2`, [c.bid, c.uid]);
  }

  // ── Exports ──
  async askExport(c: Ctx, d: ExportDto) {
    const { report, format, ...params } = d;
    if (report === 'backup' && c.role !== 'OWNER') throw new ForbiddenException('Only the owner can make a backup of the shop');
    const known = report === 'everything' ? { name: 'Everything in this shop' } : report === 'backup' ? { name: 'Shop backup' } : REPORTS.find((r) => r.key === report);
    if (!known) throw new BadRequestException('Report not found');
    const waiting = await this.db.one(`SELECT count(*) AS n_count FROM khata.exports WHERE business_id=$1 AND status='WAITING' AND created_at > now()-interval '1 hour'`, [c.bid]);
    if (waiting!.nCount >= 5) throw new BadRequestException('Five files are already being made. Wait for one to finish.');
    return this.db.tx(async (m) => {
      const e = await this.db.insert('khata.exports', { businessId: c.bid, report, format: report === 'everything' ? 'xlsx' : report === 'backup' ? 'bak' : format ?? 'xlsx', params, title: known.name, createdBy: c.uid }, m);
      await this.queue.add('export', { id: e.id }, { bid: c.bid, key: `export:${e.id}` }, m);
      return e;
    });
  }
  exports(c: Ctx) {
    return this.db.q(`SELECT e.id, e.title, e.format, e.status, e.created_at, f.size FROM khata.exports e LEFT JOIN khata.files f ON f.id=e.file_id WHERE e.business_id=$1 AND (e.format<>'bak' OR e.created_by=$2) ORDER BY e.created_at DESC LIMIT 30`, [c.bid, c.uid]);
  }
  async exportFile(c: Ctx, id: string) {
    const e = await this.db.one(`SELECT title, format, file_id FROM khata.exports WHERE business_id=$1 AND id=$2 AND status='READY' AND (format<>'bak' OR created_by=$3)`, [c.bid, id, c.uid]);
    if (!e) throw new NotFoundException('This file is not ready, or is older than 7 days');
    return { ...(await this.core.file(c, e.fileId)), title: e.title as string };
  }
  private async export(bid: string, id: string) {
    const e = await this.db.one(`SELECT * FROM khata.exports WHERE id=$1 AND status='WAITING'`, [id]);
    if (!e) return;
    const c: Ctx = { bid, uid: e.createdBy, name: '', role: 'OWNER', can: allowed('OWNER') };
    let data: Buffer;
    if (e.report === 'everything') data = await fullExport(this.db, bid);
    else if (e.report === 'backup') data = await this.backup.make(bid, e.createdBy);
    else {
      const r = await this.reports.build(c, e.report, e.params.from, e.params.to, e.params.partyId);
      data = e.format === 'pdf' ? await reportPdf(r) : await reportXlsx(r);
    }
    const file = await this.core.keepFile(bid, e.createdBy, e.format === 'pdf' ? 'application/pdf' : e.format === 'bak' ? BACKUP : XLSX, data);
    await this.db.q(`UPDATE khata.exports SET status='READY', file_id=$2 WHERE id=$1`, [id, file.id]);
    await this.queue.notify(bid, { kind: 'EXPORT', permission: 'reports', ...(e.format === 'bak' && { userId: e.createdBy }), title: `${e.title} is ready to download`, body: e.format === 'bak' ? 'Keep the file somewhere safe. It is kept here for 7 days.' : 'It is kept for 7 days.', link: '/app/reports?r=files' });
  }

  private async cleanup() {
    for (const f of await this.db.q(`DELETE FROM khata.exports WHERE created_at < now()-interval '7 days' RETURNING file_id`)) {
      if (!f.fileId) continue;
      const [file] = await this.db.q(`DELETE FROM khata.files WHERE id=$1 RETURNING storage_key`, [f.fileId]);
      if (file) await this.storage.remove(file);
    }
    await this.db.q(`DELETE FROM khata.jobs WHERE (status='DONE' AND created_at < now()-interval '14 days') OR (status='FAILED' AND created_at < now()-interval '60 days')`);
    await this.db.q(`DELETE FROM khata.notifications WHERE created_at < now()-interval '90 days'`);
    // Only what Khata itself put there. The other Askus apps look after their own.
    await this.db.q(`DELETE FROM identity.otp_codes WHERE identifier LIKE 'khata:%' AND created_at < now()-interval '2 days'`);
    await this.db.q(`DELETE FROM identity.sessions WHERE app='khata' AND expires_at < now()-interval '30 days'`);
    await this.db.q(`DELETE FROM identity.push_devices d WHERE NOT EXISTS (SELECT 1 FROM identity.sessions s WHERE s.family_id=d.family_id AND s.revoked_at IS NULL AND s.expires_at > now())`);
  }
}
