import { BadRequestException, HttpException, Injectable, Logger, NotFoundException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomBytes } from 'crypto';
import { EntityManager } from 'typeorm';
import { Db, Row, shopScope } from './common/db';
import { Queue } from './common/queue';
import { seal, unseal } from './common/secrets';
import { rupees, todayIST } from './common/util';
import { Ctx, allowed } from './access';
import { BillsService } from './bills.service';
import { CoreService, isUnique } from './core.service';
import { GatewayDto, PaymentLinkDto, SettleDto } from './dto';
import { signed } from './messaging.service';

interface Payment { id: string; amount: number }
interface HookBody { event?: string; payload?: { payment_link?: { entity?: { id?: string; reference_id?: string } }; payment?: { entity?: { id?: string; amount?: number; currency?: string; status?: string } } } }
const SELECT = `SELECT l.id, l.party_id, p.name AS party_name, p.mobile AS party_mobile, l.bill_id, b.number AS bill_number, l.amount_paise, l.received_paise, l.status, l.url, l.problem, l.provider_payment_id, l.created_at, l.paid_at
  FROM khata.payment_links l JOIN khata.parties p ON p.id=l.party_id LEFT JOIN khata.bills b ON b.id=l.bill_id WHERE l.business_id=$1`;

/**
 * Payment links through the shop's own Razorpay account. The money goes from the customer to the shop and never through Askus.
 * A link counts as paid only when Razorpay itself says so: in a message with a valid signature, or in answer to our own question.
 */
@Injectable()
export class GatewayService {
  private readonly logger = new Logger('Payments');
  constructor(private readonly db: Db, private readonly config: ConfigService, private readonly core: CoreService, private readonly bills: BillsService, private readonly queue: Queue) {}
  private api() { return this.config.get<string>('KHATA_RAZORPAY_API_URL')?.trim() || 'https://api.razorpay.com/v1'; }

  private async ask(keys: { keyId: string; secret: string }, path: string, body?: object): Promise<{ status: number; body: Row }> {
    const res = await fetch(this.api() + path, {
      method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15_000), body: body ? JSON.stringify(body) : undefined,
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`${keys.keyId}:${keys.secret}`).toString('base64')}` },
    }).catch(() => null);
    if (!res || res.status >= 500 || res.status === 429) throw new ServiceUnavailableException('Razorpay did not answer. Try again in a minute.');
    return { status: res.status, body: ((await res.json().catch(() => null)) ?? {}) as Row };
  }

  // ── The shop's account ──
  /** The key secret is never shown again. The webhook secret is, because the owner has to paste it at Razorpay. */
  async view(c: Ctx) {
    const g = await this.db.one(`SELECT * FROM khata.gateways WHERE business_id=$1`, [c.bid]);
    if (!g) return { ready: false };
    const own = c.role === 'OWNER';
    return { ready: g.enabled, test: g.keyId.startsWith('rzp_test_'), heardAt: g.heardAt, ...(own ? { keyId: g.keyId, hookPath: `/webhooks/razorpay/${g.hookToken}`, hookSecret: unseal(g.hookSecret, c.bid) } : {}) };
  }
  async save(c: Ctx, d: GatewayDto) {
    const old = await this.db.one(`SELECT key_id, key_secret, hook_secret FROM khata.gateways WHERE business_id=$1`, [c.bid]);
    if (!d.keySecret && old?.keyId !== d.keyId) throw new BadRequestException('Enter the key secret too');
    const secret = d.keySecret ?? unseal(old!.keySecret, c.bid);
    const r = await this.ask({ keyId: d.keyId, secret }, '/payment_links?count=1');
    if (r.status !== 200) throw new BadRequestException('Razorpay did not accept these keys. Check them and try again.');
    await this.db.q(`INSERT INTO khata.gateways (business_id, key_id, key_secret, hook_secret) VALUES ($1,$2,$3,$4) ON CONFLICT (business_id) DO UPDATE SET key_id=$2, key_secret=$3, enabled=true, updated_at=now()`,
      [c.bid, d.keyId, seal(secret, c.bid), old?.hookSecret ?? seal(randomBytes(24).toString('hex'), c.bid)]);
    await this.core.log(c, 'gateway.save', 'Connected Razorpay for payment links');
    return this.view(c);
  }
  /** No new links. Payments on links already sent are still recorded, so the keys stay. */
  async stop(c: Ctx) {
    await this.db.q(`UPDATE khata.gateways SET enabled=false, updated_at=now() WHERE business_id=$1`, [c.bid]);
    await this.core.log(c, 'gateway.stop', 'Stopped payment links');
    return this.view(c);
  }
  private async keys(bid: string, forNew = false) {
    const g = await this.db.one(`SELECT key_id, key_secret, enabled FROM khata.gateways WHERE business_id=$1`, [bid]);
    if (!g || (forNew && !g.enabled)) throw new BadRequestException('Payment links are not set up in this shop yet. The owner can do it in Settings.');
    return { keyId: g.keyId as string, secret: unseal(g.keySecret, bid) };
  }

  // ── Links ──
  links(c: Ctx, q: { billId?: string; partyId?: string; status?: string; offset?: number }) {
    return this.db.q(`${SELECT} AND ($2::uuid IS NULL OR l.bill_id=$2) AND ($3::uuid IS NULL OR l.party_id=$3) AND ($4::text IS NULL OR l.status=$4) AND l.url IS NOT NULL ORDER BY l.created_at DESC LIMIT 50 OFFSET $5`, [c.bid, q.billId ?? null, q.partyId ?? null, q.status ?? null, q.offset ?? 0]);
  }
  private async link(c: Ctx, id: string): Promise<Row> {
    const l = await this.db.one(`${SELECT} AND l.id=$2`, [c.bid, id]);
    if (!l) throw new NotFoundException('Payment link not found');
    return l;
  }
  async create(c: Ctx, d: PaymentLinkDto) {
    if (!d.billId === !d.partyId) throw new BadRequestException('Choose a bill or a customer');
    const bill = d.billId ? await this.bills.bill(c, d.billId) : null;
    if (bill && (bill.type !== 'SALE' || bill.cancelledAt)) throw new BadRequestException('This bill cannot take a payment');
    if (bill && !bill.partyId) throw new BadRequestException('Add the customer to the bill first');
    if (bill && d.amountPaise > bill.totalPaise - bill.paidPaise) throw new BadRequestException(`Only ${rupees(bill.totalPaise - bill.paidPaise)} is left to pay`);
    const party = await this.core.party(c, bill?.partyId ?? d.partyId!);
    if (party.type !== 'CUSTOMER' || party.archivedAt) throw new BadRequestException('Choose a customer');
    const again = await this.db.one(`${SELECT} AND l.url IS NOT NULL AND (l.client_id=$2 OR (l.status='OPEN' AND l.party_id=$3 AND l.bill_id IS NOT DISTINCT FROM $4 AND l.amount_paise=$5)) ORDER BY l.created_at DESC LIMIT 1`, [c.bid, d.clientId ?? null, party.id, d.billId ?? null, d.amountPaise]);
    if (again) return again;
    const keys = await this.keys(c.bid, true);
    // Saved first, so whatever happens next, a payment on it can always be matched.
    let id: string;
    try { id = (await this.db.insert('khata.payment_links', { businessId: c.bid, clientId: d.clientId, partyId: party.id, billId: d.billId, amountPaise: d.amountPaise, createdBy: c.uid })).id; }
    catch (e) { if (isUnique(e)) throw new BadRequestException('This link is already being made'); throw e; }
    const shop = (await this.db.one(`SELECT name FROM khata.businesses WHERE id=$1`, [c.bid]))!;
    // Razorpay would send its own messages for these; the shop shares the link itself.
    const made = await this.ask(keys, '/payment_links', { amount: d.amountPaise, currency: 'INR', reference_id: id, description: `${bill ? `Bill ${bill.number}` : 'Payment'} at ${shop.name}`.slice(0, 200), notify: { sms: false, email: false }, reminder_enable: false }).catch((e: Error) => e);
    const url = !(made instanceof Error) && made.status < 300 && typeof made.body.id === 'string' && /^https?:\/\//.test(made.body.short_url) ? made.body.short_url : null;
    if (!url) {
      await this.db.q(`UPDATE khata.payment_links SET status='CANCELLED', client_id=NULL, problem='The link could not be made', updated_at=now() WHERE id=$1`, [id]);
      if (!(made instanceof Error)) this.logger.warn(`Razorpay answered ${made.status} to a new link`);
      throw made instanceof Error ? made : new ServiceUnavailableException('Razorpay could not make the link. Check the payment settings.');
    }
    await this.db.q(`UPDATE khata.payment_links SET provider_link_id=$2, url=$3, updated_at=now() WHERE id=$1`, [id, (made as { body: Row }).body.id, url]);
    await this.core.log(c, 'link.create', `Payment link of ${rupees(d.amountPaise)} for ${party.name}`);
    return this.link(c, id);
  }
  /** Asks Razorpay about one link, for when its message has not come. */
  async check(c: Ctx, id: string) {
    const l = await this.db.one(`SELECT id, status, provider_link_id FROM khata.payment_links WHERE business_id=$1 AND id=$2`, [c.bid, id]);
    if (!l?.providerLinkId) throw new NotFoundException('Payment link not found');
    if (l.status === 'OPEN' || l.status === 'CANCELLED') await this.hear(c.bid, l.id, await this.ask(await this.keys(c.bid), `/payment_links/${encodeURIComponent(l.providerLinkId)}`));
    return this.link(c, id);
  }
  private async hear(bid: string, id: string, r: { status: number; body: Row }) {
    if (r.status !== 200) throw new ServiceUnavailableException('Razorpay does not know this link. Check that the keys belong to the same account.');
    const pay = ((r.body.payments ?? []) as Row[]).find((p) => p.status === 'captured' && typeof p.payment_id === 'string');
    if (r.body.status === 'paid' && pay) await this.paid(bid, id, { id: pay.payment_id, amount: Number(pay.amount) });
    else if (['cancelled', 'expired'].includes(r.body.status)) await this.closed(bid, id);
  }
  async cancel(c: Ctx, id: string) {
    const l = await this.db.one(`SELECT id, status, provider_link_id FROM khata.payment_links WHERE business_id=$1 AND id=$2`, [c.bid, id]);
    if (!l?.providerLinkId) throw new NotFoundException('Payment link not found');
    if (l.status !== 'OPEN') throw new BadRequestException('Only a link that is still open can be cancelled');
    const keys = await this.keys(c.bid), path = `/payment_links/${encodeURIComponent(l.providerLinkId)}`;
    const r = await this.ask(keys, `${path}/cancel`, {});
    // Someone may have paid a moment ago. Then Razorpay refuses, and the payment is recorded instead.
    if (r.status !== 200) await this.hear(c.bid, id, await this.ask(keys, path)); else await this.closed(c.bid, id);
    await this.core.log(c, 'link.cancel', 'Cancelled a payment link');
    return this.link(c, id);
  }
  private closed(bid: string, id: string) { return this.db.q(`UPDATE khata.payment_links SET status='CANCELLED', updated_at=now() WHERE business_id=$1 AND id=$2 AND status='OPEN'`, [bid, id]); }

  // ── What Razorpay tells us ──
  async hook(token: string, raw: Buffer | undefined, signature: string | undefined, body: HookBody) {
    const g = /^[0-9a-f]{36}$/.test(token) ? await this.db.one(`SELECT business_id, hook_secret FROM khata.gateways WHERE hook_token=$1`, [token]) : undefined;
    if (!g || !signed(raw, unseal(g.hookSecret, g.businessId), signature)) throw new UnauthorizedException();
    await shopScope.run(g.businessId, async () => {
      await this.db.q(`UPDATE khata.gateways SET heard_at=now() WHERE business_id=$1`, [g.businessId]);
      const e = body.payload?.payment_link?.entity, p = body.payload?.payment?.entity;
      // The shop may use the same account for other things. Links we did not make are left alone.
      const l = e?.id ? await this.db.one(`SELECT id FROM khata.payment_links WHERE business_id=$1 AND (provider_link_id=$2 OR id::text=$3)`, [g.businessId, e.id, e.reference_id ?? null]) : undefined;
      if (!l) return;
      if (body.event === 'payment_link.paid' && p?.id && Number.isSafeInteger(p.amount) && p.currency === 'INR' && p.status === 'captured') await this.paid(g.businessId, l.id, { id: p.id, amount: p.amount! });
      else if (body.event === 'payment_link.cancelled' || body.event === 'payment_link.expired') await this.closed(g.businessId, l.id);
    });
  }
  /** Records a payment that Razorpay confirmed. The same news twice changes nothing. What does not fit is kept for a person to look at. */
  private async paid(bid: string, id: string, pay: Payment) {
    await this.db.tx(async (m) => {
      const l = await this.db.one(`SELECT * FROM khata.payment_links WHERE business_id=$1 AND id=$2 FOR UPDATE`, [bid, id], m);
      if (!l || !['OPEN', 'CANCELLED'].includes(l.status)) return;
      const c: Ctx = { bid, uid: l.createdBy, name: '', role: 'OWNER', can: allowed('OWNER'), via: 'payment link' };
      const party = await this.core.party(c, l.partyId, m);
      let problem: string | null = null, cash: string | undefined;
      if (l.status === 'CANCELLED') problem = 'It was paid after the link was cancelled.';
      else if (pay.amount !== l.amountPaise) problem = `The link was for ${rupees(l.amountPaise)}.`;
      else {
        try { cash = await this.post(c, l, pay.amount, m); }
        // Our own checks answer before anything is written, so the rest of the transaction is still good.
        catch (e) { if (!(e instanceof HttpException) || e.getStatus() >= 500) throw e; problem = `${e.message}.`; }
      }
      await this.db.q(`UPDATE khata.payment_links SET status=$2, provider_payment_id=$3, received_paise=$4, problem=$5, cash_entry_id=$6, paid_at=now(), updated_at=now() WHERE id=$1`, [id, problem ? 'CHECK' : 'PAID', pay.id, pay.amount, problem, cash ?? null], m);
      await this.queue.notify(bid, problem
        ? { kind: 'PAYMENT', permission: 'money', title: `Check a payment of ${rupees(pay.amount)} from ${party.name}`, body: problem, link: '/app/payment-links' }
        : { kind: 'PAYMENT', permission: 'money', title: `${party.name} paid ${rupees(pay.amount)}`, body: 'Paid through a payment link. It is in the khata and the cashbook.', link: l.billId ? `/app/bills/view?id=${l.billId}` : `/app/khata?id=${l.partyId}` }, m);
    });
  }
  private async post(c: Ctx, l: Row, amountPaise: number, m: EntityManager, onBill = true) {
    const pay = { amountPaise, mode: 'ONLINE' as const, entryDate: todayIST() };
    return l.billId && onBill ? this.bills.payIn(c, l.billId, pay, m) : (await this.core.entryIn(c, l.partyId, { ...pay, kind: 'GOT', note: 'Paid through a payment link' }, m)).cashId;
  }
  /** A person decided: the money goes to the customer's khata, or it was dealt with elsewhere, such as given back at Razorpay. */
  async settle(c: Ctx, id: string, d: SettleDto) {
    await this.db.tx(async (m) => {
      const l = await this.db.one(`SELECT * FROM khata.payment_links WHERE business_id=$1 AND id=$2 FOR UPDATE`, [c.bid, id], m);
      if (!l) throw new NotFoundException('Payment link not found');
      if (l.status !== 'CHECK') throw new BadRequestException('This payment is already sorted out');
      const cash = d.as === 'KHATA' ? await this.post(c, l, l.receivedPaise, m, false) : null;
      await this.db.q(`UPDATE khata.payment_links SET status=$2, cash_entry_id=$3, updated_at=now() WHERE id=$1`, [id, cash ? 'PAID' : 'SETTLED', cash], m);
      if (!cash) await this.core.log(c, 'link.settle', `Marked a payment of ${rupees(l.receivedPaise)} as dealt with`, m);
    });
    return this.link(c, id);
  }
}
