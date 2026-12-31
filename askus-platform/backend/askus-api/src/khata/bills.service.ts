import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Db, Row } from './common/db';
import { MAX_PAISE, rupees } from './common/util';
import { ApprovalNeeded, Ctx } from './access';
import { CoreService, PAGE, isUnique, like } from './core.service';
import { CouponsService } from './coupons.service';
import { BillDto, BillPaymentDto, BillQuery, BillType, DraftDto } from './dto';
import { StockService, batchText } from './stock.service';
import { couponShares, financialYear, taxLine } from './tax';

/** What each kind of bill does to the party's khata, the cashbook and stock. */
const EFFECT: Record<Exclude<BillType, 'ESTIMATE'>, { bill: 'GAVE' | 'GOT'; pay: 'GAVE' | 'GOT'; cash: 'IN' | 'OUT'; stock: 1 | -1 }> = {
  SALE: { bill: 'GAVE', pay: 'GOT', cash: 'IN', stock: -1 },
  SALE_RETURN: { bill: 'GOT', pay: 'GAVE', cash: 'OUT', stock: 1 },
  PURCHASE: { bill: 'GOT', pay: 'GAVE', cash: 'OUT', stock: 1 },
  PURCHASE_RETURN: { bill: 'GAVE', pay: 'GOT', cash: 'IN', stock: -1 },
};
export const BILL_LABEL: Record<BillType, string> = { SALE: 'Sale', PURCHASE: 'Purchase', SALE_RETURN: 'Sale return', PURCHASE_RETURN: 'Purchase return', ESTIMATE: 'Estimate' };
const SERIES: Record<BillType, string> = { SALE: '', PURCHASE: 'PB', SALE_RETURN: 'CN', PURCHASE_RETURN: 'DN', ESTIMATE: 'EST' };

/** What a caller inside the API may settle for a bill. None of it can come from a request. */
interface Inside {
  /** The purchase order whose goods arrived. */
  order?: { purchaseOrderId: string; orderLineIds: string[] };
  /** A coupon already promised to an online buyer. It covers the first `lines` lines, so not the delivery charge. */
  coupon?: { id: string; code: string; offPaise: number; lines: number };
  payInFull?: boolean;
  /** The bill being changed. */
  billId?: string;
}

@Injectable()
export class BillsService {
  constructor(private readonly db: Db, private readonly core: CoreService, private readonly stock: StockService, private readonly coupons: CouponsService) {}

  // ── Bills ──
  async bills(c: Ctx, q: BillQuery) {
    const args = [c.bid, q.type ?? null, q.partyId ?? null, q.from ?? null, q.to ?? null, like(q.q)];
    const status = q.status === 'cancelled' ? 'b.cancelled_at IS NOT NULL' : q.status === 'unpaid' ? 'b.cancelled_at IS NULL AND b.paid_paise<b.total_paise' : q.status === 'paid' ? 'b.cancelled_at IS NULL AND b.paid_paise=b.total_paise' : 'true';
    const where = `b.business_id=$1 AND ($2::text IS NULL OR b.type=$2) AND ($3::uuid IS NULL OR b.party_id=$3) AND ($4::date IS NULL OR b.bill_date>=$4)
      AND ($5::date IS NULL OR b.bill_date<=$5) AND ($6::text IS NULL OR b.number ILIKE $6 OR b.party_name ILIKE $6 OR b.reference_no ILIKE $6) AND ${status}`;
    const [rows, sum] = await Promise.all([
      this.db.q(`SELECT b.* FROM khata.bills b WHERE ${where} ORDER BY b.bill_date DESC, b.created_at DESC LIMIT ${PAGE} OFFSET $7`, [...args, q.offset ?? 0]),
      this.db.one(`SELECT count(*) AS bill_count, COALESCE(sum(total_paise),0)::bigint AS total_paise, COALESCE(sum(total_paise-paid_paise),0)::bigint AS unpaid_paise FROM khata.bills b WHERE ${where} AND ${q.status === 'cancelled' ? 'true' : 'b.cancelled_at IS NULL'}`, args),
    ]);
    return { ...sum, rows };
  }
  async bill(c: Ctx, id: string, m?: EntityManager): Promise<Row> {
    const b = await this.db.one(`SELECT b.*, p.mobile AS party_mobile, p.address AS party_address, l.name AS location_name, m.name AS by_name FROM khata.bills b LEFT JOIN khata.parties p ON p.id=b.party_id
      LEFT JOIN khata.locations l ON l.id=b.location_id LEFT JOIN khata.members m ON m.business_id=b.business_id AND m.user_id=b.created_by WHERE b.business_id=$1 AND b.id=$2`, [c.bid, id], m);
    if (!b) throw new NotFoundException('Bill not found');
    const lines = await this.db.q(`SELECT l.*, COALESCE(i.track_batches, false) AS track_batches FROM khata.bill_lines l LEFT JOIN khata.items i ON i.id=l.item_id WHERE l.business_id=$1 AND l.bill_id=$2 ORDER BY l.position`, [c.bid, id], m);
    const payments = await this.db.q(`SELECT id, direction, mode, amount_paise, entry_date FROM khata.cash_entries WHERE business_id=$1 AND bill_id=$2 AND voided_at IS NULL ORDER BY entry_date, created_at`, [c.bid, id], m);
    return { ...b, lines, payments };
  }

  async createBill(c: Ctx, d: BillDto) {
    try {
      const id = await this.db.tx(async (m) => {
        if (!c.can.includes('approve')) await this.mustAsk(c, d, m);
        return this.writeBill(c, d, m);
      });
      return this.bill(c, id);
    } catch (e) {
      const saved = d.clientId && isUnique(e) ? await this.db.one(`SELECT id FROM khata.bills WHERE business_id=$1 AND client_id=$2`, [c.bid, d.clientId]) : undefined;
      if (saved) return this.bill(c, saved.id);
      throw e;
    }
  }

  /** What is paid with a new bill, checked. */
  private paidNow(d: BillDto, { head: { totalPaise }, party }: Awaited<ReturnType<BillsService['work']>>, inside: Inside = {}): number {
    const paid = d.type === 'ESTIMATE' ? 0 : inside.payInFull ? totalPaise : d.paidPaise ?? 0;
    if (paid > totalPaise) throw new BadRequestException('The amount paid is more than the bill total');
    if (paid && !d.mode) throw new BadRequestException('Choose cash or online for the payment');
    if (!party && d.type !== 'ESTIMATE' && paid !== totalPaise) throw new BadRequestException('Choose a customer to leave an amount unpaid');
    return paid;
  }
  private async mustAsk(c: Ctx, d: BillDto, m: EntityManager, billId?: string) {
    const { reason } = await this.check(c, d, billId, m);
    if (reason) throw new ApprovalNeeded(reason);
  }
  /** What a bill would come to, and why it has to wait for someone who can approve, if it does. */
  async check(c: Ctx, d: BillDto, billId?: string, m?: EntityManager): Promise<{ reason: string | null; totalPaise: number; partyName: string }> {
    if (!m) return this.db.tx((t) => this.check(c, d, billId, t));
    const w = await this.work(c, d, m, { billId });
    if (!billId) this.paidNow(d, w);
    return { reason: billId && !c.can.includes('bills') ? 'Changing a saved bill needs approval.' : await this.overLimit(c, d, w, m), totalPaise: w.head.totalPaise, partyName: w.head.partyName };
  }
  /**
   * The limits an owner sets for people who cannot approve. A lower price counts as a discount just like one typed in the discount box;
   * a coupon does not, because the owner made it.
   */
  private async overLimit(c: Ctx, d: BillDto, { shop, party, lines, head }: Awaited<ReturnType<BillsService['work']>>, m: EntityManager): Promise<string | null> {
    if (c.can.includes('approve')) return null;
    const over = (limit: number | null, what: string) => (limit === null || head.totalPaise <= limit ? null : limit ? `${what} over ${rupees(limit)} need approval.` : `${what} need approval.`);
    if (d.type === 'SALE_RETURN') return over(shop.approveReturnPaise, 'Returns');
    if (d.type === 'PURCHASE') return over(shop.approvePurchasePaise, 'Purchases');
    if (d.type !== 'SALE' || shop.approveDiscountBps === null) return null;
    const special = new Map(party?.priceListId ? (await this.db.q(`SELECT item_id, price_paise FROM khata.price_list_items WHERE business_id=$1 AND price_list_id=$2`, [c.bid, party.priceListId], m)).map((p) => [p.itemId, p.pricePaise as number]) : []);
    let full = 0, asked = 0;
    for (const { row, item } of lines) {
      const at = (pricePaise: number, taxInclusive: boolean, discountPaise = 0) => taxLine({ qtyMilli: row.qtyMilli, pricePaise, discountPaise, taxInclusive, gstBps: row.gstBps }, false).taxablePaise;
      full += Math.max(item ? at(special.get(item.id) ?? item.salePricePaise, item.taxInclusive) : 0, at(row.pricePaise, row.taxInclusive));
      asked += at(row.pricePaise, row.taxInclusive, row.discountPaise - row.couponPaise);
    }
    const bps = full ? Math.ceil(((full - asked) * 10000) / full) : 0;
    return bps > shop.approveDiscountBps ? `This is ${Math.round(bps / 10) / 10}% below your prices. ${shop.approveDiscountBps ? `More than ${shop.approveDiscountBps / 100}%` : 'Any discount'} needs approval.` : null;
  }

  /** Checks the form and works out every amount. Nothing is written yet. */
  private async work(c: Ctx, d: BillDto, m: EntityManager, inside: Inside = {}) {
    const shop = (await this.db.one(`SELECT * FROM khata.businesses WHERE id=$1`, [c.bid], m))!;
    const party = d.partyId ? await this.core.party(c, d.partyId, m) : null;
    if (party?.archivedAt) throw new BadRequestException('Restore this contact before billing');
    const sells = d.type === 'SALE' || d.type === 'SALE_RETURN' || d.type === 'ESTIMATE';
    if (!party && !sells) throw new BadRequestException('Choose a supplier');
    if (party && (party.type === 'CUSTOMER') !== sells) throw new BadRequestException(sells ? 'Choose a customer' : 'Choose a supplier');
    if (d.dueDate && d.dueDate < d.billDate) throw new BadRequestException('The due date is before the bill date');
    if (d.couponCode && d.type !== 'SALE') throw new BadRequestException('A coupon works only on a sale');
    if (d.fileId) await this.core.requireFile(c, d.fileId, m);

    const state = d.stateCode ?? party?.stateCode ?? shop.stateCode;
    const interstate = !!(state && shop.stateCode && state !== shop.stateCode);
    const ids = [...new Set(d.lines.map((l) => l.itemId).filter(Boolean))];
    const items = new Map((ids.length ? await this.db.q(`SELECT * FROM khata.items WHERE business_id=$1 AND id=ANY($2)`, [c.bid, ids], m) : []).map((i) => [i.id, i]));
    if (items.size !== ids.length) throw new BadRequestException('An item on this bill no longer exists');

    const incoming = d.type === 'PURCHASE' || d.type === 'SALE_RETURN';
    const inputs = d.lines.map((l) => {
      const input = { qtyMilli: l.qtyMilli, pricePaise: l.pricePaise, discountPaise: l.discountPaise ?? 0, taxInclusive: l.taxInclusive ?? false, gstBps: l.gstBps ?? 0 };
      const { grossPaise, totalPaise } = taxLine(input, interstate);
      if (input.discountPaise > grossPaise) throw new BadRequestException(`The discount on ${l.name} is more than its price`);
      return { input, netPaise: grossPaise - input.discountPaise, totalPaise, taxInclusive: input.taxInclusive, gstBps: input.gstBps };
    });
    const before = inputs.reduce((s, l) => s + l.totalPaise, 0);
    const coupon = inside.coupon ?? (d.couponCode ? await this.coupons.use(c.bid, d.couponCode, { totalPaise: before, partyId: party?.id, mobile: party?.mobile, billId: inside.billId }, m) : null);
    const shares = coupon ? couponShares(inputs.slice(0, inside.coupon?.lines), coupon.offPaise) : [];
    const lines = d.lines.map((l, position) => {
      const couponPaise = shares[position] ?? 0;
      const input = { ...inputs[position].input, discountPaise: inputs[position].input.discountPaise + couponPaise };
      const { grossPaise, ...tax } = taxLine(input, interstate);
      const item = l.itemId ? items.get(l.itemId)! : null;
      const row: Row = { ...input, ...tax, couponPaise, position, itemId: l.itemId, name: l.name, hsn: l.hsn, unit: l.unit, costPaise: item?.purchasePricePaise ?? 0, ...(incoming ? { batchNo: l.batchNo, expiryDate: l.batchNo ? l.expiryDate : null } : {}) };
      return { grossPaise, item, product: item?.kind === 'PRODUCT', row };
    });
    const sum = (k: string) => lines.reduce((s, l) => s + l.row[k], 0);
    const exact = sum('totalPaise');
    const totalPaise = Math.round(exact / 100) * 100;
    if (totalPaise > MAX_PAISE) throw new BadRequestException('This bill is too large');
    const head = {
      referenceNo: d.referenceNo ?? null, partyId: party?.id ?? null, partyName: party?.name ?? d.partyName ?? 'Cash sale', partyGstin: party?.gstin ?? null, locationId: d.locationId ?? null,
      billDate: d.billDate, dueDate: d.dueDate ?? null, stateCode: state, interstate, notes: d.notes ?? null, fileId: d.fileId ?? null, couponId: coupon?.id ?? null, couponCode: coupon?.code ?? null, couponPaise: sum('couponPaise'),
      subtotalPaise: lines.reduce((s, l) => s + l.grossPaise, 0), discountPaise: sum('discountPaise'), taxablePaise: sum('taxablePaise'),
      cgstPaise: sum('cgstPaise'), sgstPaise: sum('sgstPaise'), igstPaise: sum('igstPaise'), roundOffPaise: totalPaise - exact, totalPaise,
    };
    return { shop, party, lines, head };
  }

  /** Writes the lines of a bill, and what they do to stock, the khata and points. */
  private async post(c: Ctx, b: Row, w: Awaited<ReturnType<BillsService['work']>>, m: EntityManager) {
    const { shop, party, lines } = w;
    if (b.type !== 'ESTIMATE') {
      const fx = EFFECT[b.type as keyof typeof EFFECT];
      const goods = lines.filter((l) => l.product);
      const used = await this.stock.move(c, m, goods.map(({ row }) => ({ itemId: row.itemId, qtyMilli: fx.stock * row.qtyMilli, reason: 'BILL', billId: b.id, moveDate: b.billDate, locationId: b.locationId, batchNo: row.batchNo, expiryDate: row.expiryDate })));
      goods.forEach(({ row }, i) => { row.batchNo ??= batchText(used[i]); });
      if (party && b.totalPaise) {
        await this.db.insert('khata.ledger_entries', { businessId: c.bid, partyId: party.id, kind: fx.bill, amountPaise: b.totalPaise, entryDate: b.billDate, note: `${BILL_LABEL[b.type as BillType]} ${b.number}`, source: 'BILL', billId: b.id, createdBy: c.uid }, m);
      }
      if (b.type === 'PURCHASE') {
        // The latest purchase price becomes the item's cost for profit reports.
        for (const { row } of lines) if (row.itemId) await this.db.q(`UPDATE khata.items SET purchase_price_paise=$3, updated_at=now() WHERE business_id=$1 AND id=$2`, [c.bid, row.itemId, Math.round((row.taxablePaise * 1000) / row.qtyMilli)], m);
      }
      const points = party && shop.loyaltyEarnPaise && b.type.startsWith('SALE') ? Math.floor(b.totalPaise / shop.loyaltyEarnPaise) : 0;
      if (points) await this.db.insert('khata.loyalty_entries', { businessId: c.bid, partyId: party!.id, pointsCount: b.type === 'SALE' ? points : -points, billId: b.id, createdBy: c.uid }, m);
    }
    for (const l of lines) await this.db.insert('khata.bill_lines', { businessId: c.bid, billId: b.id, ...l.row }, m);
  }

  /** Saves a bill. Also used when goods of a purchase order arrive, for online orders, and for a bill someone approved. */
  async writeBill(c: Ctx, d: BillDto, m: EntityManager, inside: Inside = {}): Promise<string> {
    const w = await this.work(c, d, m, inside);
    const { totalPaise } = w.head;
    const paidPaise = this.paidNow(d, w, inside);
    if (inside.order) w.lines.forEach((l, i) => { l.row.orderLineId = inside.order!.orderLineIds[i]; });

    const number = await this.nextNumber(c, SERIES[d.type] || w.shop.invoicePrefix, d.billDate, m);
    const b = await this.db.insert('khata.bills', { businessId: c.bid, clientId: d.clientId, type: d.type, number, ...w.head, paidPaise, purchaseOrderId: inside.order?.purchaseOrderId, createdBy: c.uid }, m);
    await this.post(c, b, w, m);
    if (paidPaise) await this.writePayment(c, b, paidPaise, d.mode!, d.billDate, m);
    if (d.draftId) await this.db.q(`DELETE FROM khata.bill_drafts WHERE business_id=$1 AND id=$2`, [c.bid, d.draftId], m);
    await this.core.log(c, 'bill.create', `${BILL_LABEL[d.type]} ${number} ${rupees(totalPaise)}: ${b.partyName}`, m);
    return b.id;
  }

  /**
   * Changes a saved bill. It keeps its number and its payments; the version before the change is kept too.
   * Everything the old version did to stock and the khata is undone, then done again for the new one.
   */
  async editBill(c: Ctx, id: string, d: BillDto) {
    await this.db.tx(async (m) => {
      if (!c.can.includes('approve') || !c.can.includes('bills')) await this.mustAsk(c, d, m, id);
      await this.changeBill(c, id, d, m);
    });
    return this.bill(c, id);
  }
  async changeBill(c: Ctx, id: string, d: BillDto, m: EntityManager) {
    const old = await this.db.one(`SELECT * FROM khata.bills WHERE business_id=$1 AND id=$2 FOR UPDATE`, [c.bid, id], m);
    if (!old) throw new NotFoundException('Bill not found');
    if (old.cancelledAt) throw new BadRequestException('A cancelled bill cannot be changed');
    if (old.purchaseOrderId) throw new BadRequestException('This bill came from a purchase order. Cancel it and receive the goods again.');
    if (old.type !== d.type) throw new BadRequestException('The type of a saved bill cannot change');
    if (financialYear(old.billDate) !== financialYear(d.billDate)) throw new BadRequestException('The number belongs to its financial year, so the date must stay in the same one');
    const w = await this.work(c, d, m, { billId: id });
    if (w.head.totalPaise < old.paidPaise) throw new BadRequestException(`${rupees(old.paidPaise)} is already paid, so the total cannot be less than that`);
    if (!w.party && d.type !== 'ESTIMATE' && old.paidPaise !== w.head.totalPaise) throw new BadRequestException('Choose a customer to leave an amount unpaid');
    await this.db.insert('khata.bill_revisions', { businessId: c.bid, billId: id, snapshot: await this.bill(c, id, m), editedBy: c.uid }, m);

    const moved = old.partyId !== w.head.partyId;
    const before = await this.undoStock(c, id, m);
    await this.db.q(`UPDATE khata.ledger_entries SET voided_at=now(), voided_by=$2 WHERE bill_id=$1 AND voided_at IS NULL AND (source='BILL' OR $3)`, [id, c.uid, moved], m);
    await this.db.q(`UPDATE khata.loyalty_entries SET voided_at=now() WHERE bill_id=$1 AND voided_at IS NULL`, [id], m);
    await this.db.q(`DELETE FROM khata.bill_lines WHERE bill_id=$1`, [id], m);
    const keys = Object.entries(w.head);
    const b = (await this.db.one(`UPDATE khata.bills SET ${keys.map(([k], i) => `${k.replace(/([A-Z])/g, '_$1').toLowerCase()}=$${i + 2}`).join(',')}, edited_at=now() WHERE id=$1 RETURNING *`, [id, ...keys.map(([, v]) => v)], m))!;
    await this.post(c, b, w, m);
    if (moved && b.partyId) {
      for (const p of await this.db.q(`SELECT * FROM khata.cash_entries WHERE bill_id=$1 AND voided_at IS NULL ORDER BY created_at`, [id], m)) await this.partyPayment(c, b, p.amountPaise, p.mode, p.entryDate, m);
    }
    await this.stock.refuseNegative(c, m, before);
    await this.core.log(c, 'bill.edit', `Changed ${b.number}: ${rupees(old.totalPaise)} to ${rupees(b.totalPaise)}`, m);
  }
  /** Takes back what a bill did to stock. Returns the items it had brought in, which may now be short. */
  private async undoStock(c: Ctx, id: string, m: EntityManager) {
    await this.db.q(`SELECT id FROM khata.items WHERE business_id=$1 AND id IN (SELECT item_id FROM khata.stock_moves WHERE bill_id=$2) ORDER BY id FOR NO KEY UPDATE`, [c.bid, id], m);
    const rows = await this.db.q(`UPDATE khata.stock_moves SET voided_at=now() WHERE bill_id=$1 AND voided_at IS NULL RETURNING item_id, qty_milli`, [id], m);
    return rows.filter((r) => r.qtyMilli > 0).map((r) => r.itemId as string);
  }
  revisions(c: Ctx, id: string) {
    return this.db.q(`SELECT r.id, r.snapshot, r.created_at, m.name AS by_name FROM khata.bill_revisions r LEFT JOIN khata.members m ON m.business_id=r.business_id AND m.user_id=r.edited_by WHERE r.business_id=$1 AND r.bill_id=$2 ORDER BY r.id DESC`, [c.bid, id]);
  }

  // ── Drafts ──
  drafts(c: Ctx) {
    return this.db.q(`SELECT d.id, d.type, d.title, d.total_paise, d.updated_at, m.name AS by_name FROM khata.bill_drafts d LEFT JOIN khata.members m ON m.business_id=d.business_id AND m.user_id=d.created_by WHERE d.business_id=$1 ORDER BY d.updated_at DESC LIMIT 200`, [c.bid]);
  }
  async draft(c: Ctx, id: string) {
    const d = await this.db.one(`SELECT id, type, title, data, updated_at FROM khata.bill_drafts WHERE business_id=$1 AND id=$2`, [c.bid, id]);
    if (!d) throw new NotFoundException('Draft not found');
    return d;
  }
  async saveDraft(c: Ctx, d: DraftDto, id?: string) {
    if (JSON.stringify(d.data).length > 200_000) throw new BadRequestException('This draft is too large');
    const row = id ? await this.db.update('khata.bill_drafts', c.bid, id, d) : await this.db.insert('khata.bill_drafts', { ...d, businessId: c.bid, createdBy: c.uid });
    if (!row) throw new NotFoundException('Draft not found');
    return { id: row.id };
  }
  async removeDraft(c: Ctx, id: string) {
    await this.db.q(`DELETE FROM khata.bill_drafts WHERE business_id=$1 AND id=$2`, [c.bid, id]);
  }

  /** The counter row is locked until the bill commits, so numbers are unique with no gaps. */
  async nextNumber(c: Ctx, prefix: string, day: string, m: EntityManager) {
    const series = `${prefix}/${financialYear(day)}`;
    const r = await this.db.one(`INSERT INTO khata.bill_counters (business_id, series, last_no) VALUES ($1,$2,1)
      ON CONFLICT (business_id, series) DO UPDATE SET last_no=khata.bill_counters.last_no+1 RETURNING last_no`, [c.bid, series], m);
    return `${series}/${String(r!.lastNo).padStart(4, '0')}`;
  }

  private async writePayment(c: Ctx, b: Row, amountPaise: number, mode: string, day: string, m: EntityManager, clientId?: string) {
    const fx = EFFECT[b.type as keyof typeof EFFECT];
    if (b.partyId) await this.partyPayment(c, b, amountPaise, mode, day, m);
    return this.db.insert('khata.cash_entries', { businessId: c.bid, clientId, direction: fx.cash, mode, amountPaise, entryDate: day, category: BILL_LABEL[b.type as BillType], note: `${b.number}, ${b.partyName}`, source: 'BILL', billId: b.id, createdBy: c.uid }, m);
  }

  private partyPayment(c: Ctx, b: Row, amountPaise: number, mode: string, day: string, m: EntityManager) {
    return this.db.insert('khata.ledger_entries', { businessId: c.bid, partyId: b.partyId, kind: EFFECT[b.type as keyof typeof EFFECT].pay, amountPaise, entryDate: day, mode, note: `Payment for ${b.number}`, source: 'BILL_PAYMENT', billId: b.id, createdBy: c.uid }, m);
  }

  async payBill(c: Ctx, id: string, d: BillPaymentDto) {
    try {
      await this.db.tx((m) => this.payIn(c, id, d, m));
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('This payment was already recorded');
      throw e;
    }
    return this.bill(c, id);
  }

  /** Records a payment on a bill as part of something larger. Returns its cashbook entry. */
  async payIn(c: Ctx, id: string, d: BillPaymentDto, m: EntityManager): Promise<string> {
    const b = await this.db.one(`SELECT * FROM khata.bills WHERE business_id=$1 AND id=$2 FOR UPDATE`, [c.bid, id], m);
    if (!b) throw new NotFoundException('Bill not found');
    const same = d.clientId && (await this.db.one(`SELECT id FROM khata.cash_entries WHERE business_id=$1 AND client_id=$2 AND bill_id=$3`, [c.bid, d.clientId, id], m));
    if (same) return same.id;
    if (b.cancelledAt || b.type === 'ESTIMATE') throw new BadRequestException('This bill cannot take a payment');
    const left = b.totalPaise - b.paidPaise;
    if (d.amountPaise > left) throw new BadRequestException(left ? `Only ${rupees(left)} is left to pay` : 'This bill is already paid');
    await this.db.q(`UPDATE khata.bills SET paid_paise=paid_paise+$2 WHERE id=$1`, [id, d.amountPaise], m);
    const cash = await this.writePayment(c, b, d.amountPaise, d.mode, d.entryDate, m, d.clientId);
    // Nothing is left to plan for a bill that is paid.
    if (d.amountPaise === left) await this.db.q(`UPDATE khata.planned_payments SET cancelled_at=now(), updated_at=now() WHERE bill_id=$1 AND paid_at IS NULL AND cancelled_at IS NULL`, [id], m);
    await this.core.log(c, 'bill.pay', `Payment ${rupees(d.amountPaise)} on ${b.number}`, m);
    return cash.id;
  }

  /** The bill and its number stay on record; everything it did to the khata, cash and stock is undone. */
  async cancelBill(c: Ctx, id: string) {
    if (!c.can.includes('bills')) throw new ApprovalNeeded('Cancelling a bill needs approval.');
    await this.db.tx((m) => this.undoBill(c, id, m));
    return this.bill(c, id);
  }
  async undoBill(c: Ctx, id: string, m: EntityManager) {
    const b = await this.db.one(`UPDATE khata.bills SET cancelled_at=now(), cancelled_by=$3 WHERE business_id=$1 AND id=$2 AND cancelled_at IS NULL RETURNING number, purchase_order_id`, [c.bid, id, c.uid], m);
    if (!b) throw new NotFoundException('Bill not found or already cancelled');
    await this.db.q(`UPDATE khata.ledger_entries SET voided_at=now(), voided_by=$2 WHERE bill_id=$1 AND voided_at IS NULL`, [id, c.uid], m);
    await this.db.q(`UPDATE khata.cash_entries SET voided_at=now(), voided_by=$2 WHERE bill_id=$1 AND voided_at IS NULL`, [id, c.uid], m);
    await this.db.q(`UPDATE khata.loyalty_entries SET voided_at=now() WHERE bill_id=$1 AND voided_at IS NULL`, [id], m);
    await this.stock.refuseNegative(c, m, await this.undoStock(c, id, m));
    if (b.purchaseOrderId) await this.db.q(`UPDATE khata.purchase_order_lines o SET received_milli=o.received_milli-l.qty_milli FROM khata.bill_lines l WHERE l.bill_id=$1 AND l.order_line_id=o.id`, [id], m);
    await this.db.q(`UPDATE khata.store_orders SET bill_id=NULL, status='ACCEPTED', updated_at=now() WHERE business_id=$1 AND bill_id=$2`, [c.bid, id], m);
    await this.db.q(`UPDATE khata.planned_payments SET cancelled_at=now(), updated_at=now() WHERE bill_id=$1 AND paid_at IS NULL AND cancelled_at IS NULL`, [id], m);
    await this.core.log(c, 'bill.cancel', `Cancelled ${b.number}`, m);
  }
}
