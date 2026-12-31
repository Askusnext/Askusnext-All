import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Db, Row, shopScope } from './common/db';
import { Queue } from './common/queue';
import { rupees, todayIST } from './common/util';
import { ApprovalNeeded, Ctx } from './access';
import { BillsService } from './bills.service';
import { CoreService, isUnique } from './core.service';
import { CouponsService } from './coupons.service';
import { PurchaseOrderDto, ReceiveDto, StoreBillDto, StoreCouponDto, StoreDto, StoreOrderDto } from './dto';
import { PlansService } from './plans.service';
import { RatingsService } from './ratings.service';
import { couponShares, taxLine } from './tax';

const PO_STATUS = `CASE WHEN o.cancelled_at IS NOT NULL THEN 'CANCELLED' WHEN (SELECT bool_and(l.received_milli>=l.qty_milli) FROM khata.purchase_order_lines l WHERE l.purchase_order_id=o.id) THEN 'RECEIVED'
  WHEN EXISTS (SELECT 1 FROM khata.purchase_order_lines l WHERE l.purchase_order_id=o.id AND l.received_milli>0) THEN 'PART' ELSE 'OPEN' END`;
const NEXT: Record<string, string[]> = { NEW: ['ACCEPTED', 'REJECTED'], ACCEPTED: ['READY', 'REJECTED'], READY: ['DONE', 'REJECTED'] };

@Injectable()
export class OrdersService {
  constructor(private readonly db: Db, private readonly core: CoreService, private readonly bills: BillsService, private readonly queue: Queue, private readonly plans: PlansService, private readonly coupons: CouponsService, private readonly ratings: RatingsService) {}

  // ── Purchase orders ──
  purchaseOrders(c: Ctx) {
    return this.db.q(`SELECT o.id, o.number, o.order_date, o.expected_date, o.total_paise, o.party_id, p.name AS party_name, ${PO_STATUS} AS status FROM khata.purchase_orders o JOIN khata.parties p ON p.id=o.party_id WHERE o.business_id=$1 ORDER BY o.order_date DESC, o.created_at DESC LIMIT 200`, [c.bid]);
  }
  async purchaseOrder(c: Ctx, id: string): Promise<Row> {
    const o = await this.db.one(`SELECT o.*, p.name AS party_name, p.mobile AS party_mobile, p.address AS party_address, p.gstin AS party_gstin, l.name AS location_name, ${PO_STATUS} AS status
      FROM khata.purchase_orders o JOIN khata.parties p ON p.id=o.party_id LEFT JOIN khata.locations l ON l.id=o.location_id WHERE o.business_id=$1 AND o.id=$2`, [c.bid, id]);
    if (!o) throw new NotFoundException('Purchase order not found');
    const [lines, bills] = await Promise.all([
      this.db.q(`SELECT l.*, COALESCE(i.track_batches,false) AS track_batches FROM khata.purchase_order_lines l LEFT JOIN khata.items i ON i.id=l.item_id WHERE l.business_id=$1 AND l.purchase_order_id=$2 ORDER BY l.position`, [c.bid, id]),
      this.db.q(`SELECT id, number, bill_date, total_paise, cancelled_at FROM khata.bills WHERE business_id=$1 AND purchase_order_id=$2 ORDER BY created_at`, [c.bid, id]),
    ]);
    return { ...o, lines, bills };
  }
  /** Checks an order, works out its total, and says why it needs approval, if it does. */
  async checkPurchaseOrder(c: Ctx, d: PurchaseOrderDto, m?: EntityManager) {
    const { lines } = d;
    const party = await this.core.party(c, d.partyId, m);
    if (party.type !== 'SUPPLIER' || party.archivedAt) throw new BadRequestException('Choose a supplier');
    const ids = [...new Set(lines.map((l) => l.itemId).filter(Boolean))];
    if ((await this.db.q(`SELECT id FROM khata.items WHERE business_id=$1 AND id=ANY($2)`, [c.bid, ids], m)).length !== ids.length) throw new BadRequestException('An item no longer exists');
    if (d.locationId && !(await this.db.one(`SELECT id FROM khata.locations WHERE business_id=$1 AND id=$2 AND archived_at IS NULL`, [c.bid, d.locationId], m))) throw new BadRequestException('Choose a stock location');
    const total = lines.reduce((s, l) => s + taxLine({ ...l, gstBps: l.gstBps ?? 0, discountPaise: 0, taxInclusive: false }, false).totalPaise, 0);
    const totalPaise = Math.round(total / 100) * 100;
    const limit = c.can.includes('approve') ? null : (await this.db.one(`SELECT approve_purchase_paise FROM khata.businesses WHERE id=$1`, [c.bid], m))!.approvePurchasePaise;
    return { totalPaise, partyName: party.name as string, reason: limit !== null && totalPaise > limit ? (limit ? `Purchases over ${rupees(limit)} need approval.` : 'Purchases need approval.') : null };
  }
  async writePurchaseOrder(c: Ctx, d: PurchaseOrderDto, m: EntityManager): Promise<string> {
    const { lines, ...head } = d;
    const { totalPaise, partyName, reason } = await this.checkPurchaseOrder(c, d, m);
    if (reason) throw new ApprovalNeeded(reason);
    const o = await this.db.insert('khata.purchase_orders', { ...head, businessId: c.bid, number: await this.bills.nextNumber(c, 'PO', d.orderDate, m), totalPaise, createdBy: c.uid }, m);
    for (const [position, l] of lines.entries()) await this.db.insert('khata.purchase_order_lines', { ...l, businessId: c.bid, purchaseOrderId: o.id, position }, m);
    await this.core.log(c, 'po.create', `Ordered ${rupees(totalPaise)} from ${partyName}: ${o.number}`, m);
    return o.id;
  }
  async createPurchaseOrder(c: Ctx, d: PurchaseOrderDto) {
    try {
      const id = await this.db.tx((m) => this.writePurchaseOrder(c, d, m));
      return this.purchaseOrder(c, id);
    } catch (e) {
      const saved = d.clientId && isUnique(e) ? await this.db.one(`SELECT id FROM khata.purchase_orders WHERE business_id=$1 AND client_id=$2`, [c.bid, d.clientId]) : undefined;
      if (saved) return this.purchaseOrder(c, saved.id);
      throw e;
    }
  }
  /** What arrived becomes a purchase bill, so stock, the supplier's khata and cash all follow the usual rules. */
  async receive(c: Ctx, id: string, d: ReceiveDto) {
    const { lines, ...bill } = d;
    try {
      await this.db.tx(async (m) => {
        const o = await this.db.one(`SELECT * FROM khata.purchase_orders WHERE business_id=$1 AND id=$2 FOR UPDATE`, [c.bid, id], m);
        if (!o) throw new NotFoundException('Purchase order not found');
        if (o.cancelledAt) throw new BadRequestException('This order is cancelled');
        const ordered = new Map((await this.db.q(`SELECT * FROM khata.purchase_order_lines WHERE purchase_order_id=$1`, [id], m)).map((l) => [l.id, l]));
        const got = lines.map((l) => {
          const x = ordered.get(l.lineId);
          if (!x) throw new BadRequestException('A line does not belong to this order');
          if (l.qtyMilli > x.qtyMilli - x.receivedMilli) throw new BadRequestException(`Only ${(x.qtyMilli - x.receivedMilli) / 1000} ${x.unit} of ${x.name} is still to come`);
          return { itemId: x.itemId, name: x.name, hsn: x.hsn, unit: x.unit, gstBps: x.gstBps, taxInclusive: false, qtyMilli: l.qtyMilli, pricePaise: l.pricePaise, batchNo: l.batchNo, expiryDate: l.expiryDate };
        });
        await this.bills.writeBill(c, { ...bill, type: 'PURCHASE', partyId: o.partyId, locationId: o.locationId, lines: got }, m, { order: { purchaseOrderId: id, orderLineIds: lines.map((l) => l.lineId) } });
        for (const l of lines) await this.db.q(`UPDATE khata.purchase_order_lines SET received_milli=received_milli+$2 WHERE id=$1`, [l.lineId, l.qtyMilli], m);
      });
    } catch (e) {
      if (!(d.clientId && isUnique(e))) throw e;
    }
    return this.purchaseOrder(c, id);
  }
  /** Goods already received stay as they are; nothing more is expected. */
  async cancelPurchaseOrder(c: Ctx, id: string) {
    const o = await this.db.one(`UPDATE khata.purchase_orders SET cancelled_at=now() WHERE business_id=$1 AND id=$2 AND cancelled_at IS NULL RETURNING number`, [c.bid, id]);
    if (!o) throw new NotFoundException('Order not found or already cancelled');
    await this.core.log(c, 'po.cancel', `Cancelled ${o.number}`);
    return this.purchaseOrder(c, id);
  }
  /** Items at or below their low mark, with how many to order. What is already on order is taken off. */
  reorder(c: Ctx) {
    return this.db.q(`SELECT i.id, i.name, i.unit, i.hsn, i.gst_bps, i.purchase_price_paise, i.stock_milli, i.low_stock_milli, x.n AS on_order_milli,
        greatest(CASE WHEN i.reorder_milli>0 THEN i.reorder_milli ELSE i.low_stock_milli*2-i.stock_milli END - x.n, 0)::bigint AS suggested_milli,
        (SELECT b.party_id FROM khata.bill_lines l JOIN khata.bills b ON b.id=l.bill_id WHERE l.item_id=i.id AND b.type='PURCHASE' AND b.cancelled_at IS NULL ORDER BY b.bill_date DESC LIMIT 1) AS last_supplier_id
      FROM khata.items i, LATERAL (SELECT COALESCE(sum(l.qty_milli-l.received_milli),0)::bigint AS n FROM khata.purchase_order_lines l JOIN khata.purchase_orders o ON o.id=l.purchase_order_id WHERE l.item_id=i.id AND o.cancelled_at IS NULL AND l.received_milli<l.qty_milli) x
      WHERE i.business_id=$1 AND i.archived_at IS NULL AND i.kind='PRODUCT' AND i.low_stock_milli>0 AND i.stock_milli<=i.low_stock_milli ORDER BY lower(i.name) LIMIT 500`, [c.bid]);
  }

  // ── Online shop, for the shopkeeper ──
  async store(c: Ctx) {
    const [s, items] = await Promise.all([this.db.one(`SELECT * FROM khata.storefronts WHERE business_id=$1`, [c.bid]), this.db.one(`SELECT count(*) AS item_count FROM khata.items WHERE business_id=$1 AND online AND archived_at IS NULL`, [c.bid])]);
    return { ...(s ?? { slug: null, enabled: false, headline: null, delivers: false, deliveryPaise: 0, minOrderPaise: 0, showRatings: false }), itemCount: items!.itemCount };
  }
  async saveStore(c: Ctx, d: StoreDto) {
    if (d.enabled) await this.plans.requireOnlineShop(c.bid);
    try {
      const v = [c.bid, d.slug, d.enabled, d.headline ?? null, d.delivers, d.deliveryPaise, d.minOrderPaise, d.showRatings ?? null];
      await this.db.q(`INSERT INTO khata.storefronts (business_id, slug, enabled, headline, delivers, delivery_paise, min_order_paise, show_ratings) VALUES ($1,$2,$3,$4,$5,$6,$7,COALESCE($8,false))
        ON CONFLICT (business_id) DO UPDATE SET slug=$2, enabled=$3, headline=$4, delivers=$5, delivery_paise=$6, min_order_paise=$7, show_ratings=COALESCE($8, storefronts.show_ratings), updated_at=now()`, v);
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('Another shop already uses this address');
      throw e;
    }
    await this.core.log(c, 'store.save', `${d.enabled ? 'Online shop is open' : 'Online shop is closed'}: ${d.slug}`);
    return this.store(c);
  }
  orders(c: Ctx) {
    return this.db.q(`SELECT o.*, b.number AS bill_number FROM khata.store_orders o LEFT JOIN khata.bills b ON b.id=o.bill_id WHERE o.business_id=$1 ORDER BY (o.status IN ('DONE','REJECTED')), o.created_at DESC LIMIT 200`, [c.bid]);
  }
  private async order(c: Ctx, id: string) {
    const o = await this.db.one(`SELECT * FROM khata.store_orders WHERE business_id=$1 AND id=$2`, [c.bid, id]);
    if (!o) throw new NotFoundException('Order not found');
    return o;
  }
  async setOrder(c: Ctx, id: string, status: string) {
    const o = await this.order(c, id);
    if (!NEXT[o.status]?.includes(status)) throw new BadRequestException('This order has already moved on');
    if (status === 'REJECTED' && o.billId) throw new BadRequestException('Cancel its bill first');
    const [r] = await this.db.q(`UPDATE khata.store_orders SET status=$3, updated_at=now() WHERE business_id=$1 AND id=$2 AND status=$4 RETURNING *`, [c.bid, id, status, o.status]);
    if (!r) throw new ConflictException('Someone else just changed this order');
    await this.core.log(c, 'order.status', `Order ${o.number}: ${status.toLowerCase()}`);
    return r;
  }
  /** Makes the sale bill for an order, adding the buyer as a customer if their number is new. */
  async billOrder(c: Ctx, id: string, d: StoreBillDto) {
    const o = await this.order(c, id);
    if (o.status === 'REJECTED') throw new BadRequestException('This order was rejected');
    if (o.billId) throw new BadRequestException('This order already has a bill');
    const lines = [...o.lines, ...(o.deliveryPaise ? [{ itemId: null, name: 'Delivery', unit: 'pcs', hsn: null, qtyMilli: 1000, pricePaise: o.deliveryPaise, gstBps: 0, taxInclusive: false }] : [])];
    const billId = await this.db.tx(async (m) => {
      // Locked, so two taps cannot make two bills.
      const now = await this.db.one(`SELECT bill_id FROM khata.store_orders WHERE id=$1 FOR UPDATE`, [id], m);
      if (now!.billId) throw new BadRequestException('This order already has a bill');
      const known = await this.db.one(`SELECT id FROM khata.parties WHERE business_id=$1 AND type='CUSTOMER' AND mobile=$2 AND archived_at IS NULL`, [c.bid, o.mobile], m);
      const partyId = (known ?? (await this.core.insertParty(c, { type: 'CUSTOMER', name: o.name, mobile: o.mobile, address: o.address }, m))).id;
      const b = await this.bills.writeBill(c, { type: 'SALE', partyId, billDate: todayIST(), notes: `Online order ${o.number}`, mode: d.paid ? d.mode : undefined, lines: lines.map((l: Row) => ({ itemId: l.itemId, name: l.name, hsn: l.hsn, unit: l.unit, qtyMilli: l.qtyMilli, pricePaise: l.pricePaise, gstBps: l.gstBps, taxInclusive: l.taxInclusive })) }, m, { payInFull: d.paid, coupon: o.couponId ? { id: o.couponId, code: o.couponCode, offPaise: o.couponPaise, lines: o.lines.length } : undefined });
      await this.db.q(`UPDATE khata.store_orders SET bill_id=$2, status=CASE status WHEN 'NEW' THEN 'ACCEPTED' ELSE status END, updated_at=now() WHERE id=$1`, [id, b], m);
      return b;
    });
    return { billId };
  }

  // ── Online shop, for buyers. No login, so only what a buyer needs. ──
  private async open(slug: string) {
    const s = await this.db.one(`SELECT s.*, b.name, b.phone, b.address, b.upi_id, b.logo_file_id, b.allow_negative_stock FROM khata.storefronts s JOIN khata.businesses b ON b.id=s.business_id WHERE s.slug=$1 AND s.enabled AND b.deleted_at IS NULL`, [slug.toLowerCase()]);
    if (!s) throw new NotFoundException('This shop is not open online');
    return s;
  }
  async publicStore(slug: string) {
    const s = await this.open(slug);
    const items = await this.db.q(`SELECT i.*, g.name AS group_name, g.option_names FROM khata.items i LEFT JOIN khata.item_groups g ON g.id=i.group_id WHERE i.business_id=$1 AND i.online AND i.archived_at IS NULL ORDER BY COALESCE(i.category,'~'), lower(COALESCE(g.name, i.name)), i.position, i.created_at, i.id LIMIT 1000`, [s.businessId]);
    return {
      name: s.name, headline: s.headline, phone: s.phone, address: s.address, logo: s.logoFileId, delivers: s.delivers, deliveryPaise: s.deliveryPaise, minOrderPaise: s.minOrderPaise, coupons: (await this.db.one(`SELECT EXISTS (SELECT 1 FROM khata.coupons WHERE business_id=$1 AND online AND active) AS yes`, [s.businessId]))!.yes,
      ratings: s.showRatings ? await this.ratings.open(s.businessId) : null,
      items: items.map((i) => ({ id: i.id, name: i.name, unit: i.unit, category: i.category, description: i.description, photo: i.photoFileId, group: i.groupId ? { id: i.groupId, name: i.groupName, options: i.optionNames.map((name: string, n: number) => ({ name, value: i.options[n] })) } : null, pricePaise: this.price(i, 1000), left: i.kind === 'SERVICE' || s.allowNegativeStock ? null : Math.max(i.stockMilli, 0) })),
    };
  }
  /** What the buyer pays, GST included. */
  private price(i: Row, qtyMilli: number) {
    return taxLine({ qtyMilli, pricePaise: i.salePricePaise, discountPaise: 0, taxInclusive: i.taxInclusive, gstBps: i.gstBps }, false).totalPaise;
  }
  /** Only photos that are on show: anything else in the shop's files stays private. */
  async publicPhoto(slug: string, id: string) {
    const s = await this.open(slug);
    const shown = s.logoFileId === id || (await this.db.one(`SELECT 1 AS ok FROM khata.items WHERE business_id=$1 AND photo_file_id=$2 AND online AND archived_at IS NULL LIMIT 1`, [s.businessId, id]));
    if (!shown) throw new NotFoundException('Photo not found');
    return this.core.file({ bid: s.businessId }, id);
  }
  async placeOrder(slug: string, d: StoreOrderDto) {
    const s = await this.open(slug);
    if (d.address && !s.delivers) throw new BadRequestException('This shop does not deliver. Leave the address empty to collect it.');
    const track = (o: Row) => ({ number: o.number, trackToken: o.trackToken });
    return shopScope.run(s.businessId, async () => {
      const open = await this.db.one(`SELECT count(*) AS open_count FROM khata.store_orders WHERE business_id=$1 AND mobile=$2 AND status='NEW' AND client_id<>$3`, [s.businessId, d.mobile, d.clientId]);
      if (open!.openCount >= 5) throw new BadRequestException('The shop has not answered your earlier orders yet. Call them instead.');
      // Buyers do not log in, so somebody could send orders without end.
      const all = await this.db.one(`SELECT count(*) AS open_count FROM khata.store_orders WHERE business_id=$1 AND status='NEW'`, [s.businessId]);
      if (all!.openCount >= 200) throw new BadRequestException('This shop has many orders waiting and cannot take more right now. Call them instead.');
      const { lines, goods } = await this.basket(s, d.lines);
      if (goods < s.minOrderPaise) throw new BadRequestException(`The smallest order is ${rupees(s.minOrderPaise)}`);
      const deliveryPaise = d.address ? s.deliveryPaise : 0;
      try {
        return await this.db.tx(async (m) => {
          const coupon = d.couponCode ? await this.coupons.use(s.businessId, d.couponCode, { totalPaise: goods, mobile: d.mobile, online: true }, m) : null;
          const totalPaise = Math.round(((coupon ? this.afterCoupon(lines, coupon.offPaise) : goods) + deliveryPaise) / 100) * 100;
          const o = await this.db.insert('khata.store_orders', { businessId: s.businessId, clientId: d.clientId, number: await this.bills.nextNumber({ bid: s.businessId } as Ctx, 'ON', todayIST(), m), name: d.name, mobile: d.mobile, address: d.address, note: d.note, couponId: coupon?.id, couponCode: coupon?.code, couponPaise: coupon?.offPaise ?? 0, deliveryPaise, totalPaise, lines: JSON.stringify(lines) }, m);
          await this.queue.notify(s.businessId, { kind: 'ORDER', permission: 'orders', title: `New online order ${rupees(totalPaise)}`, body: `${d.name}, ${lines.length} ${lines.length === 1 ? 'item' : 'items'}`, link: '/app/online' }, m);
          return track(o);
        });
      } catch (e) {
        const saved = isUnique(e) ? await this.db.one(`SELECT number, track_token FROM khata.store_orders WHERE business_id=$1 AND client_id=$2`, [s.businessId, d.clientId]) : undefined;
        if (saved) return track(saved);
        throw e;
      }
    });
  }
  /** Prices always come from the shop's own list, never from the buyer's page. */
  private async basket(s: Row, asked: { itemId: string; qtyMilli: number }[]) {
    const items = new Map((await this.db.q(`SELECT * FROM khata.items WHERE business_id=$1 AND id=ANY($2) AND online AND archived_at IS NULL`, [s.businessId, asked.map((l) => l.itemId)])).map((i) => [i.id, i]));
    const lines = asked.map((l) => {
      const i = items.get(l.itemId);
      if (!i) throw new BadRequestException('Something in your basket is no longer sold. Refresh the page.');
      if (i.kind === 'PRODUCT' && !s.allowNegativeStock && l.qtyMilli > i.stockMilli) throw new BadRequestException(`Only ${Math.max(i.stockMilli, 0) / 1000} ${i.unit} of ${i.name} is left`);
      return { itemId: i.id, name: i.name, unit: i.unit, hsn: i.hsn, qtyMilli: l.qtyMilli, pricePaise: i.salePricePaise, gstBps: i.gstBps, taxInclusive: i.taxInclusive, totalPaise: this.price(i, l.qtyMilli) };
    });
    return { lines, goods: lines.reduce((t, l) => t + l.totalPaise, 0) };
  }
  /** What the goods come to with a coupon, worked out the same way as the bill will be. */
  private afterCoupon(lines: Row[], offPaise: number) {
    const net = lines.map((l) => ({ netPaise: Math.round((l.qtyMilli * l.pricePaise) / 1000), totalPaise: l.totalPaise, taxInclusive: l.taxInclusive, gstBps: l.gstBps }));
    return couponShares(net, offPaise).reduce((t, discountPaise, n) => t + taxLine({ ...(lines[n] as { qtyMilli: number; pricePaise: number; taxInclusive: boolean; gstBps: number }), discountPaise }, false).totalPaise, 0);
  }
  /** What a buyer sees after typing a coupon. It is checked again when the order is placed. */
  async tryCoupon(slug: string, d: StoreCouponDto) {
    const s = await this.open(slug);
    return shopScope.run(s.businessId, async () => {
      const { lines, goods } = await this.basket(s, d.lines);
      const k = await this.coupons.use(s.businessId, d.code, { totalPaise: goods, mobile: d.mobile, online: true });
      return { code: k.code, offPaise: goods - this.afterCoupon(lines, k.offPaise) };
    });
  }
  async trackOrder(token: string) {
    const o = /^[0-9a-f]{36}$/.test(token) ? await this.db.one(`SELECT o.id, o.number, o.status, o.address, o.lines, o.delivery_paise, o.coupon_code, o.total_paise, o.created_at, b.name AS shop_name, b.phone AS shop_phone, b.upi_id FROM khata.store_orders o JOIN khata.businesses b ON b.id=o.business_id WHERE o.track_token=$1`, [token]) : undefined;
    if (!o) throw new NotFoundException('Order not found');
    const { upiId, id, ...rest } = o;
    const pay = upiId && ['ACCEPTED', 'READY'].includes(o.status) ? `upi://pay?${new URLSearchParams({ pa: upiId, pn: o.shopName, am: (o.totalPaise / 100).toFixed(2), cu: 'INR', tn: o.number }).toString().replace(/\+/g, '%20')}` : null;
    return { ...rest, lines: o.lines.map((l: Row) => ({ name: l.name, unit: l.unit, qtyMilli: l.qtyMilli, totalPaise: l.totalPaise })), upiUrl: pay, rating: o.status === 'DONE' ? ((await this.ratings.mine({ storeOrderId: id })) ?? null) : null };
  }
}
