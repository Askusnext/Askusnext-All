import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Db, Row } from './common/db';
import { addDays, rupees, todayIST } from './common/util';
import { Ctx } from './access';
import { CoreService, isUnique } from './core.service';
import { NoteDto, PointsDto } from './dto';

/** Knowing customers: notes, follow-ups, tags, points, and what the shop's figures say. */
@Injectable()
export class CustomersService {
  constructor(private readonly db: Db, private readonly core: CoreService) {}

  async profile(c: Ctx, id: string) {
    const party = await this.core.party(c, id);
    const kind = party.type === 'CUSTOMER' ? 'SALE' : 'PURCHASE';
    const [sum, bills, items, notes, reminders, points, shop] = await Promise.all([
      this.db.one(`SELECT count(*) FILTER (WHERE type='${kind}') AS bill_count, COALESCE(sum(CASE type WHEN '${kind}' THEN total_paise ELSE -total_paise END),0)::bigint AS total_paise, max(bill_date) FILTER (WHERE type='${kind}') AS last_date
        FROM khata.bills WHERE business_id=$1 AND party_id=$2 AND cancelled_at IS NULL AND type IN ('${kind}','${kind}_RETURN')`, [c.bid, id]),
      this.db.q(`SELECT id, number, type, bill_date, total_paise, paid_paise, cancelled_at FROM khata.bills WHERE business_id=$1 AND party_id=$2 ORDER BY bill_date DESC, created_at DESC LIMIT 20`, [c.bid, id]),
      this.db.q(`SELECT l.name, l.unit, sum(l.qty_milli)::bigint AS qty_milli, max(b.bill_date) AS last_date FROM khata.bill_lines l JOIN khata.bills b ON b.id=l.bill_id WHERE b.business_id=$1 AND b.party_id=$2 AND b.type='${kind}' AND b.cancelled_at IS NULL GROUP BY l.item_id, l.name, l.unit ORDER BY count(*) DESC, 3 DESC LIMIT 5`, [c.bid, id]),
      this.db.q(`SELECT n.id, n.text, n.follow_up_on, n.done_at, n.created_at, m.name AS by_name FROM khata.party_notes n LEFT JOIN khata.members m ON m.business_id=n.business_id AND m.user_id=n.created_by WHERE n.business_id=$1 AND n.party_id=$2 ORDER BY n.created_at DESC LIMIT 100`, [c.bid, id]),
      this.db.q(`SELECT id, channel, status, balance_paise, for_day IS NOT NULL AS automatic, error, created_at FROM khata.reminders WHERE business_id=$1 AND party_id=$2 ORDER BY created_at DESC LIMIT 20`, [c.bid, id]),
      this.points(c, id),
      this.db.one(`SELECT loyalty_earn_paise, loyalty_value_paise FROM khata.businesses WHERE id=$1`, [c.bid]),
    ]);
    return { party, ...sum, bills, items, notes, reminders, points, pointValuePaise: shop!.loyaltyEarnPaise ? shop!.loyaltyValuePaise : null };
  }
  async addNote(c: Ctx, id: string, d: NoteDto) {
    await this.core.party(c, id);
    return this.db.insert('khata.party_notes', { ...d, businessId: c.bid, partyId: id, createdBy: c.uid });
  }
  async doneNote(c: Ctx, id: string, done: boolean) {
    const n = await this.db.one(`UPDATE khata.party_notes SET done_at=${done ? 'now()' : 'NULL'} WHERE business_id=$1 AND id=$2 RETURNING id, done_at`, [c.bid, id]);
    if (!n) throw new NotFoundException('Note not found');
    return n;
  }
  async removeNote(c: Ctx, id: string) {
    await this.db.q(`DELETE FROM khata.party_notes WHERE business_id=$1 AND id=$2 AND (created_by=$3 OR $4)`, [c.bid, id, c.uid, c.can.includes('entries')]);
  }
  followUps(c: Ctx) {
    return this.db.q(`SELECT n.id, n.text, n.follow_up_on, n.party_id, p.name AS party_name, p.mobile FROM khata.party_notes n JOIN khata.parties p ON p.id=n.party_id WHERE n.business_id=$1 AND n.done_at IS NULL AND n.follow_up_on<=$2 ORDER BY n.follow_up_on LIMIT 100`, [c.bid, todayIST()]);
  }
  async tags(c: Ctx) {
    return (await this.db.q(`SELECT t AS tag FROM khata.parties p, unnest(p.tags) t WHERE p.business_id=$1 AND p.archived_at IS NULL GROUP BY t ORDER BY count(*) DESC, t LIMIT 50`, [c.bid])).map((r) => r.tag as string);
  }

  private async points(c: Ctx, id: string) {
    return (await this.db.one(`SELECT COALESCE(sum(points_count),0) AS points_count FROM khata.loyalty_entries WHERE business_id=$1 AND party_id=$2 AND voided_at IS NULL`, [c.bid, id]))!.pointsCount as number;
  }
  /** Points become an amount taken off what the customer owes. No cash moves. */
  async usePoints(c: Ctx, id: string, d: PointsDto) {
    try {
      await this.db.tx(async (m) => {
        const p = await this.db.one(`SELECT name FROM khata.parties WHERE business_id=$1 AND id=$2 FOR NO KEY UPDATE`, [c.bid, id], m);
        if (!p) throw new NotFoundException('Customer not found');
        const shop = (await this.db.one(`SELECT loyalty_earn_paise, loyalty_value_paise FROM khata.businesses WHERE id=$1`, [c.bid], m))!;
        if (!shop.loyaltyEarnPaise || !shop.loyaltyValuePaise) throw new BadRequestException('Points are turned off in Settings');
        const have = (await this.db.one(`SELECT COALESCE(sum(points_count),0) AS points_count FROM khata.loyalty_entries WHERE business_id=$1 AND party_id=$2 AND voided_at IS NULL`, [c.bid, id], m))!.pointsCount;
        if (d.points > have) throw new BadRequestException(`${p.name} has ${have} points`);
        const amountPaise = d.points * shop.loyaltyValuePaise;
        const e = await this.db.insert('khata.ledger_entries', { businessId: c.bid, partyId: id, clientId: d.clientId, kind: 'GOT', amountPaise, entryDate: todayIST(), note: `${d.points} points used`, source: 'LOYALTY', createdBy: c.uid }, m);
        await this.db.insert('khata.loyalty_entries', { businessId: c.bid, partyId: id, pointsCount: -d.points, ledgerEntryId: e.id, createdBy: c.uid }, m);
        await this.core.log(c, 'points.use', `${p.name} used ${d.points} points for ${rupees(amountPaise)}`, m);
      });
    } catch (e) {
      if (!(d.clientId && isUnique(e))) throw e;
    }
    return this.profile(c, id);
  }

  // ── Insights ──
  async insights(c: Ctx, from?: string, to?: string) {
    const today = todayIST();
    to ??= today;
    from ??= addDays(to, -29);
    if (from > to) throw new BadRequestException('The start date is after the end date');
    const span = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
    if (span > 731) throw new BadRequestException('Choose two years or less');
    const before = addDays(from, -span);
    const sale = `b.business_id=$1 AND b.cancelled_at IS NULL AND b.type IN ('SALE','SALE_RETURN')`;
    const sign = `CASE b.type WHEN 'SALE' THEN 1 ELSE -1 END`;
    const step = span > 92 ? 'month' : span > 31 ? 'week' : 'day';
    const args = [c.bid, from, to];
    const [now, past, days, money, ageing, customers, best, slow] = await Promise.all([
      this.db.one(`SELECT COALESCE(sum(${sign}*b.total_paise),0)::bigint AS sales_paise, count(*) FILTER (WHERE b.type='SALE') AS bill_count, count(DISTINCT b.party_id) AS customer_count FROM khata.bills b WHERE ${sale} AND b.bill_date BETWEEN $2 AND $3`, args),
      this.db.one(`SELECT COALESCE(sum(${sign}*b.total_paise),0)::bigint AS sales_paise FROM khata.bills b WHERE ${sale} AND b.bill_date>=$2 AND b.bill_date<$3`, [c.bid, before, from]),
      this.db.q(`SELECT d::date AS start_date, COALESCE(sum(${sign}*b.total_paise),0)::bigint AS sales_paise FROM generate_series(date_trunc('${step}',$2::date),$3::date,'1 ${step}') d LEFT JOIN khata.bills b ON ${sale} AND b.bill_date BETWEEN $2 AND $3 AND date_trunc('${step}',b.bill_date)=d GROUP BY 1 ORDER BY 1`, args),
      this.db.one(`SELECT COALESCE(sum(amount_paise) FILTER (WHERE direction='IN' AND mode='CASH'),0)::bigint AS cash_paise, COALESCE(sum(amount_paise) FILTER (WHERE direction='IN' AND mode='ONLINE'),0)::bigint AS online_paise
        FROM khata.cash_entries WHERE business_id=$1 AND voided_at IS NULL AND source IN ('LEDGER','BILL') AND entry_date BETWEEN $2 AND $3`, args),
      // Payments settle the oldest dues first, so what is still owed sits in the newest entries.
      this.db.q(`SELECT CASE WHEN age<=30 THEN 0 WHEN age<=60 THEN 1 WHEN age<=90 THEN 2 ELSE 3 END AS bucket, sum(part)::bigint AS amount_paise, count(DISTINCT party_id) AS party_count FROM (
          SELECT e.party_id, $2::date-e.entry_date AS age, least(e.amount_paise, p.balance_paise-(sum(e.amount_paise) OVER (PARTITION BY e.party_id ORDER BY e.entry_date DESC, e.created_at DESC, e.id)-e.amount_paise)) AS part
          FROM khata.ledger_entries e JOIN khata.parties p ON p.id=e.party_id WHERE e.business_id=$1 AND e.voided_at IS NULL AND e.kind='GAVE' AND p.type='CUSTOMER' AND p.balance_paise>0 AND p.archived_at IS NULL) x WHERE part>0 GROUP BY 1`, [c.bid, today]),
      this.db.q(`SELECT b.party_id AS id, b.party_name AS name, sum(${sign}*b.total_paise)::bigint AS sales_paise, count(*) FILTER (WHERE b.type='SALE') AS bill_count FROM khata.bills b WHERE ${sale} AND b.party_id IS NOT NULL AND b.bill_date BETWEEN $2 AND $3 GROUP BY 1,2 ORDER BY 3 DESC LIMIT 8`, args),
      this.db.q(`SELECT l.item_id AS id, l.name, l.unit, sum(${sign}*l.qty_milli)::bigint AS qty_milli, sum(${sign}*l.taxable_paise)::bigint AS sales_paise, sum(${sign}*(l.taxable_paise-round(l.cost_paise*l.qty_milli/1000.0)))::bigint AS margin_paise FROM khata.bill_lines l JOIN khata.bills b ON b.id=l.bill_id
        WHERE ${sale} AND b.bill_date BETWEEN $2 AND $3 GROUP BY 1,2,3 ORDER BY 5 DESC LIMIT 8`, args),
      this.db.q(`SELECT i.id, i.name, i.unit, i.stock_milli, round(i.stock_milli*i.purchase_price_paise/1000.0)::bigint AS value_paise, s.last_date FROM khata.items i LEFT JOIN LATERAL (SELECT max(b.bill_date) AS last_date FROM khata.bill_lines l JOIN khata.bills b ON b.id=l.bill_id WHERE l.item_id=i.id AND b.type='SALE' AND b.cancelled_at IS NULL) s ON true
        WHERE i.business_id=$1 AND i.archived_at IS NULL AND i.kind='PRODUCT' AND i.stock_milli>0 AND i.created_at < now()-interval '30 days' AND (s.last_date IS NULL OR s.last_date<$2::date-30) ORDER BY 5 DESC LIMIT 8`, [c.bid, today]),
    ]);
    const labels = ['Up to 30 days', '31 to 60 days', '61 to 90 days', 'Over 90 days'];
    return {
      from, to, step, ...now, salesBeforePaise: past!.salesPaise, ...money, days,
      ageing: labels.map((label, i) => ({ label, amountPaise: ageing.find((a: Row) => a.bucket === i)?.amountPaise ?? 0, partyCount: ageing.find((a: Row) => a.bucket === i)?.partyCount ?? 0 })),
      customers, best, slow,
    };
  }
}
