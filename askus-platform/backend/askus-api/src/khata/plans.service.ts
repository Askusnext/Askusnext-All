import { BadRequestException, ForbiddenException, Injectable, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Db, Row } from './common/db';
import { Queue } from './common/queue';
import { webUrl } from './common/settings';
import { addDays, niceDay, rupees, todayIST } from './common/util';
import { Ctx } from './access';

/**
 * What a shop's plan allows. A limit that is not set in khata.plans means no limit.
 * A plan that ends falls back to Starter. Nothing here ever stops a shop from reading or downloading its own records.
 */
@Injectable()
export class PlansService {
  constructor(private readonly db: Db, private readonly config: ConfigService, private readonly queue: Queue) {}
  private env(k: string) { return this.config.get<string>(k)?.trim() || undefined; }

  async plan(bid: string): Promise<Row> {
    return (await this.db.one(`SELECT p.*, s.paid_until FROM khata.plans p LEFT JOIN khata.subscriptions s ON s.business_id=$1 AND s.paid_until >= $2 WHERE p.code=COALESCE((SELECT plan_code FROM khata.subscriptions WHERE business_id=$1 AND paid_until >= $2), 'STARTER')`, [bid, todayIST()]))!;
  }
  async requireTeamRoom(bid: string) {
    const [p, used] = await Promise.all([this.plan(bid), this.db.one(`SELECT count(*) AS team_count FROM khata.members WHERE business_id=$1`, [bid])]);
    if (p.teamLimit !== null && used!.teamCount >= p.teamLimit) throw new ForbiddenException(`The ${p.name} plan has room for ${p.teamLimit} people`);
  }
  async requireOnlineShop(bid: string) {
    const p = await this.plan(bid);
    if (!p.onlineShop) throw new ForbiddenException(`The online shop is not part of the ${p.name} plan`);
  }
  /** Automatic messages this shop can still send this month. */
  async remindersLeft(bid: string) {
    const p = await this.plan(bid);
    if (p.reminderLimit === null) return Infinity;
    const used = await this.db.one(`SELECT count(*) AS sent_count FROM khata.reminders WHERE business_id=$1 AND status IN ('QUEUED','SENT','DELIVERED','READ') AND for_day >= date_trunc('month', $2::date)`, [bid, todayIST()]);
    return Math.max(p.reminderLimit - used!.sentCount, 0);
  }

  async view(c: Ctx) {
    const [current, plans, team, sent, payments] = await Promise.all([
      this.plan(c.bid), this.db.q(`SELECT * FROM khata.plans ORDER BY position`),
      this.db.one(`SELECT count(*) AS n_count FROM khata.members WHERE business_id=$1`, [c.bid]),
      this.db.one(`SELECT count(*) AS n_count FROM khata.reminders WHERE business_id=$1 AND status IN ('QUEUED','SENT','DELIVERED','READ') AND for_day >= date_trunc('month', $2::date)`, [c.bid, todayIST()]),
      this.db.q(`SELECT s.id, p.name, s.amount_paise, s.paid_at, s.from_date, s.to_date FROM khata.subscription_payments s JOIN khata.plans p ON p.code=s.plan_code WHERE s.business_id=$1 AND s.paid_at IS NOT NULL ORDER BY s.paid_at DESC LIMIT 60`, [c.bid]),
    ]);
    return { current, plans, payments, used: { team: team!.nCount, reminders: sent!.nCount }, canPay: this.ready() };
  }
  private ready() { return !!(this.env('RAZORPAY_KEY_ID') && this.env('RAZORPAY_KEY_SECRET') && this.env('KHATA_RAZORPAY_WEBHOOK_SECRET')); }

  /** Makes a Razorpay payment link. The plan starts only when Razorpay's signed message says it was paid. */
  async checkout(c: Ctx, code: string) {
    const [p, now] = await Promise.all([this.db.one(`SELECT * FROM khata.plans WHERE code=$1`, [code]), this.plan(c.bid)]);
    if (!p?.pricePaise) throw new BadRequestException('This plan cannot be bought yet');
    if (now.paidUntil && now.code !== code) throw new BadRequestException(`Your ${now.name} plan is paid until ${niceDay(now.paidUntil)}. You can change it after that.`);
    if (!this.ready()) throw new ServiceUnavailableException('Payments are not set up on this server yet');
    const res = await fetch(`${this.env('KHATA_RAZORPAY_API_URL') ?? 'https://api.razorpay.com/v1'}/payment_links`, {
      method: 'POST', signal: AbortSignal.timeout(15_000),
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`${this.env('RAZORPAY_KEY_ID')}:${this.env('RAZORPAY_KEY_SECRET')}`).toString('base64')}` },
      body: JSON.stringify({ amount: p.pricePaise, currency: 'INR', description: `Askus Khata ${p.name}, one month`, callback_url: `${webUrl()}/app/settings?tab=plan`, callback_method: 'get' }),
    }).catch(() => null);
    const link = res?.ok ? ((await res.json()) as { id?: string; short_url?: string }) : null;
    if (!link?.id || !link.short_url) throw new ServiceUnavailableException('The payment page could not be opened. Try again in a minute.');
    await this.db.insert('khata.subscription_payments', { businessId: c.bid, planCode: code, amountPaise: p.pricePaise, providerLinkId: link.id });
    return { url: link.short_url };
  }
  /** Called only after the signature was checked. The same message twice changes nothing. */
  async paid(linkId: string, paymentId: string, amountPaise: number) {
    await this.db.tx(async (m) => {
      const pay = await this.db.one(`SELECT * FROM khata.subscription_payments WHERE provider_link_id=$1 AND paid_at IS NULL FOR UPDATE`, [linkId], m);
      if (!pay || pay.amountPaise !== amountPaise) return;
      const s = await this.db.one(`SELECT * FROM khata.subscriptions WHERE business_id=$1 FOR UPDATE`, [pay.businessId], m);
      const from = s && s.paidUntil >= todayIST() ? addDays(s.paidUntil, 1) : todayIST();
      const r = (await this.db.one(`SELECT ($1::date + interval '1 month' - interval '1 day')::date AS to_date`, [from], m))!;
      await this.db.q(`UPDATE khata.subscription_payments SET paid_at=now(), provider_payment_id=$2, from_date=$3, to_date=$4 WHERE id=$1`, [pay.id, paymentId, from, r.toDate], m);
      await this.db.q(`INSERT INTO khata.subscriptions (business_id, plan_code, paid_until) VALUES ($1,$2,$3) ON CONFLICT (business_id) DO UPDATE SET plan_code=$2, paid_until=$3, updated_at=now()`, [pay.businessId, pay.planCode, r.toDate], m);
      await this.queue.notify(pay.businessId, { kind: 'PLAN', permission: 'shop', title: `Plan paid until ${niceDay(r.toDate)}`, body: `${rupees(amountPaise)} received.`, link: '/app/settings?tab=plan' }, m);
    });
  }
}
