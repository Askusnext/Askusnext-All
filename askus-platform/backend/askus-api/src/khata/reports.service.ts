import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Db, Row } from './common/db';
import { addDays, monthDay, niceDay, todayIST } from './common/util';
import { Ctx } from './access';
import { BILL_LABEL } from './bills.service';
import { CoreService, IS_EXPENSE, DUE_ON, PARTY_SELECT, SIGNED } from './core.service';
import { HOME_CARDS, HomeDto } from './dto';
import { ShiftsService } from './shifts.service';
import { StaffService } from './staff.service';
import { StockService } from './stock.service';

export type ColType = 'text' | 'money' | 'date' | 'qty' | 'percent';
export interface Column { key: string; label: string; type: ColType }
export interface Report {
  title: string; subtitle: string; shop: string;
  summary: { label: string; value: number | string; type: ColType }[];
  columns: Column[]; rows: Row[]; totals?: Row;
}
const col = (key: string, label: string, type: ColType = 'text'): Column => ({ key, label, type });
const add = (rows: Row[], k: string) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
const totals = (rows: Row[], keys: string[]) => Object.fromEntries(keys.map((k) => [k, add(rows, k)]));

export const REPORTS = [
  { key: 'balances', name: 'Customer and supplier balances', group: 'Khata' },
  { key: 'transactions', name: 'All khata entries', group: 'Khata' },
  { key: 'statement', name: 'Account statement', group: 'Khata', needs: 'party' },
  { key: 'sales', name: 'Sales register', group: 'Bills' },
  { key: 'purchases', name: 'Purchase register', group: 'Bills' },
  { key: 'item-sales', name: 'Item-wise sales', group: 'Bills' },
  { key: 'gst', name: 'GST summary by rate', group: 'GST' },
  { key: 'hsn', name: 'HSN summary', group: 'GST' },
  { key: 'stock', name: 'Stock summary', group: 'Stock' },
  { key: 'stock-place', name: 'Stock by place and batch', group: 'Stock' },
  { key: 'expiry', name: 'Stock expiring in 60 days', group: 'Stock' },
  { key: 'supplier-prices', name: 'Supplier prices compared', group: 'Stock' },
  { key: 'cashbook', name: 'Cashbook', group: 'Money' },
  { key: 'closings', name: 'Daily closings', group: 'Money' },
  { key: 'expenses', name: 'Expenses by category', group: 'Money' },
  { key: 'profit', name: 'Profit and loss', group: 'Money' },
  { key: 'month', name: 'Monthly report', group: 'Money' },
  { key: 'staff', name: 'Staff attendance and salary', group: 'Staff' },
  { key: 'hours', name: 'Staff hours', group: 'Staff' },
] as const;

const SIGN = `CASE WHEN b.type IN ('SALE_RETURN','PURCHASE_RETURN') THEN -1 ELSE 1 END`;

@Injectable()
export class ReportsService {
  constructor(private readonly db: Db, private readonly core: CoreService, private readonly stock: StockService, private readonly staff: StaffService, private readonly shifts: ShiftsService) {}

  async build(c: Ctx, key: string, from?: string, to?: string, partyId?: string): Promise<Report> {
    const today = todayIST();
    to ??= today;
    from ??= `${to.slice(0, 7)}-01`;
    if (from > to) throw new BadRequestException('The start date is after the end date');
    const shop = (await this.db.one(`SELECT name FROM khata.businesses WHERE id=$1`, [c.bid]))!.name as string;
    const period = `${niceDay(from)} to ${niceDay(to)}`;
    const args = [c.bid, from, to];
    const base = { shop, subtitle: period, title: REPORTS.find((r) => r.key === key)?.name ?? '' };

    switch (key) {
      case 'balances': {
        const p = await this.core.parties(c, { sort: 'name', limit: 1_000_000 });
        const rows = p.rows.map((r) => ({ name: r.name, type: r.type === 'CUSTOMER' ? 'Customer' : 'Supplier', mobile: r.mobile, dueDate: r.dueDate, get: Math.max(r.balancePaise, 0), give: Math.max(-r.balancePaise, 0) }));
        return { ...base, subtitle: `As on ${niceDay(today)}`, rows, totals: totals(rows, ['get', 'give']),
          summary: [{ label: "You'll get", value: p.getPaise, type: 'money' }, { label: "You'll give", value: p.givePaise, type: 'money' }],
          columns: [col('name', 'Name'), col('type', 'Type'), col('mobile', 'Mobile'), col('dueDate', 'Due date', 'date'), col('get', "You'll get", 'money'), col('give', "You'll give", 'money')] };
      }
      case 'transactions': {
        const rows = await this.db.q(`SELECT e.entry_date, p.name, e.note, CASE WHEN e.kind='GAVE' THEN e.amount_paise END AS gave_paise, CASE WHEN e.kind='GOT' THEN e.amount_paise END AS got_paise
          FROM khata.ledger_entries e JOIN khata.parties p ON p.id=e.party_id WHERE e.business_id=$1 AND e.voided_at IS NULL AND e.entry_date BETWEEN $2 AND $3 ORDER BY e.entry_date, e.created_at`, args);
        const t = totals(rows, ['gavePaise', 'gotPaise']);
        return { ...base, rows, totals: t, summary: [{ label: 'You gave', value: t.gavePaise, type: 'money' }, { label: 'You got', value: t.gotPaise, type: 'money' }],
          columns: [col('entryDate', 'Date', 'date'), col('name', 'Name'), col('note', 'Details'), col('gavePaise', 'You gave', 'money'), col('gotPaise', 'You got', 'money')] };
      }
      case 'statement': {
        if (!partyId) throw new BadRequestException('Choose a customer or supplier');
        const p = await this.core.party(c, partyId);
        const all = (await this.core.entries(c, partyId, { to }, null)).reverse();
        const before = all.filter((e) => e.entryDate < from!);
        const opening = before.length ? before[before.length - 1].balancePaise : 0;
        const rows = all.filter((e) => e.entryDate >= from!).map((e) => ({ entryDate: e.entryDate, note: e.note, gavePaise: e.kind === 'GAVE' ? e.amountPaise : null, gotPaise: e.kind === 'GOT' ? e.amountPaise : null, balancePaise: e.balancePaise }));
        const closing = rows.length ? rows[rows.length - 1].balancePaise : opening;
        return { ...base, title: `Statement of ${p.name}`, rows, totals: totals(rows, ['gavePaise', 'gotPaise']),
          summary: [{ label: 'Opening balance', value: opening, type: 'money' }, { label: closing < 0 ? "You'll give" : "You'll get", value: Math.abs(closing), type: 'money' }],
          columns: [col('entryDate', 'Date', 'date'), col('note', 'Details'), col('gavePaise', 'You gave', 'money'), col('gotPaise', 'You got', 'money'), col('balancePaise', 'Balance', 'money')] };
      }
      case 'sales': case 'purchases': {
        const kind = key === 'sales' ? 'SALE' : 'PURCHASE';
        const raw = await this.db.q(`SELECT b.type, b.bill_date, b.number, b.reference_no, b.party_name, b.party_gstin, ${SIGN}*b.taxable_paise AS taxable_paise, ${SIGN}*(b.cgst_paise+b.sgst_paise+b.igst_paise) AS tax_paise,
          ${SIGN}*b.total_paise AS total_paise, ${SIGN}*(b.total_paise-b.paid_paise) AS unpaid_paise FROM khata.bills b
          WHERE b.business_id=$1 AND b.cancelled_at IS NULL AND b.type IN ('${kind}','${kind}_RETURN') AND b.bill_date BETWEEN $2 AND $3 ORDER BY b.bill_date, b.created_at`, args);
        const rows = raw.map((r) => ({ ...r, type: BILL_LABEL[r.type as keyof typeof BILL_LABEL] }));
        const t = totals(rows, ['taxablePaise', 'taxPaise', 'totalPaise', 'unpaidPaise']);
        return { ...base, rows, totals: t, summary: [{ label: key === 'sales' ? 'Net sales' : 'Net purchases', value: t.totalPaise, type: 'money' }, { label: 'Not paid on bills', value: t.unpaidPaise, type: 'money' }],
          columns: [col('billDate', 'Date', 'date'), col('number', 'Bill no.'), ...(key === 'purchases' ? [col('referenceNo', 'Supplier bill no.')] : []), col('type', 'Type'), col('partyName', 'Name'), col('partyGstin', 'GSTIN'), col('taxablePaise', 'Taxable', 'money'), col('taxPaise', 'GST', 'money'), col('totalPaise', 'Total', 'money'), col('unpaidPaise', 'Not paid', 'money')] };
      }
      case 'item-sales': {
        const rows = await this.db.q(`SELECT l.name, l.unit, sum(${SIGN}*l.qty_milli)::bigint AS qty_milli, sum(${SIGN}*l.taxable_paise)::bigint AS sales_paise, sum(${SIGN}*round(l.cost_paise*l.qty_milli/1000.0))::bigint AS cost_paise
          FROM khata.bill_lines l JOIN khata.bills b ON b.id=l.bill_id WHERE b.business_id=$1 AND b.cancelled_at IS NULL AND b.type IN ('SALE','SALE_RETURN') AND b.bill_date BETWEEN $2 AND $3
          GROUP BY l.item_id, l.name, l.unit ORDER BY 4 DESC`, args);
        for (const r of rows) r.profitPaise = r.salesPaise - r.costPaise;
        return { ...base, rows, totals: totals(rows, ['salesPaise', 'costPaise', 'profitPaise']), summary: [],
          columns: [col('name', 'Item'), col('qtyMilli', 'Quantity', 'qty'), col('unit', 'Unit'), col('salesPaise', 'Sales before GST', 'money'), col('costPaise', 'Cost', 'money'), col('profitPaise', 'Margin', 'money')] };
      }
      case 'gst': case 'hsn': {
        const by = key === 'gst' ? `CASE WHEN b.type LIKE 'SALE%' THEN 'Sales' ELSE 'Purchases' END AS side, l.gst_bps` : `COALESCE(l.hsn,'Not set') AS hsn, l.gst_bps, l.unit`;
        const types = key === 'gst' ? `('SALE','SALE_RETURN','PURCHASE','PURCHASE_RETURN')` : `('SALE','SALE_RETURN')`;
        const rows = await this.db.q(`SELECT ${by}, sum(${SIGN}*l.qty_milli)::bigint AS qty_milli, sum(${SIGN}*l.taxable_paise)::bigint AS taxable_paise, sum(${SIGN}*l.cgst_paise)::bigint AS cgst_paise, sum(${SIGN}*l.sgst_paise)::bigint AS sgst_paise, sum(${SIGN}*l.igst_paise)::bigint AS igst_paise
          FROM khata.bill_lines l JOIN khata.bills b ON b.id=l.bill_id WHERE b.business_id=$1 AND b.cancelled_at IS NULL AND b.type IN ${types} AND b.bill_date BETWEEN $2 AND $3
          GROUP BY ${key === 'gst' ? '1,2' : '1,2,3'} ORDER BY 1 DESC, 2`, args);
        for (const r of rows) r.taxPaise = r.cgstPaise + r.sgstPaise + r.igstPaise;
        const keys = ['taxablePaise', 'cgstPaise', 'sgstPaise', 'igstPaise', 'taxPaise'];
        const money = [col('taxablePaise', 'Taxable', 'money'), col('cgstPaise', 'CGST', 'money'), col('sgstPaise', 'SGST', 'money'), col('igstPaise', 'IGST', 'money'), col('taxPaise', 'Total GST', 'money')];
        if (key === 'hsn') return { ...base, rows, totals: totals(rows, keys), summary: [], columns: [col('hsn', 'HSN/SAC'), col('gstBps', 'Rate', 'percent'), col('qtyMilli', 'Quantity', 'qty'), col('unit', 'Unit'), ...money] };
        const out = add(rows.filter((r) => r.side === 'Sales'), 'taxPaise');
        const input = add(rows.filter((r) => r.side === 'Purchases'), 'taxPaise');
        // Sales and purchases are different sides of GST, so a combined total would mean nothing.
        return { ...base, rows, summary: [{ label: 'GST on sales', value: out, type: 'money' }, { label: 'GST on purchases', value: input, type: 'money' }, { label: 'Difference', value: out - input, type: 'money' }],
          columns: [col('side', 'Side'), col('gstBps', 'Rate', 'percent'), ...money] };
      }
      case 'stock': {
        const rows = (await this.stock.items(c, { limit: 1_000_000 })).filter((i) => i.kind === 'PRODUCT').map((i) => ({ name: i.name, category: i.category, stockMilli: i.stockMilli, unit: i.unit, status: i.stockMilli <= 0 ? 'Out of stock' : i.stockMilli <= i.lowStockMilli ? 'Low' : '', purchasePricePaise: i.purchasePricePaise, valuePaise: Math.round((Math.max(i.stockMilli, 0) * i.purchasePricePaise) / 1000) }));
        const t = totals(rows, ['valuePaise']);
        return { ...base, subtitle: `As on ${niceDay(today)}`, rows, totals: t, summary: [{ label: 'Stock value at cost', value: t.valuePaise, type: 'money' }],
          columns: [col('name', 'Item'), col('category', 'Category'), col('stockMilli', 'In stock', 'qty'), col('unit', 'Unit'), col('status', 'Status'), col('purchasePricePaise', 'Cost', 'money'), col('valuePaise', 'Value', 'money')] };
      }
      case 'stock-place': {
        const rows = (await this.stock.levels(c)).map((l) => ({ ...l, locationName: l.locationName ?? 'Shop' }));
        return { ...base, subtitle: `As on ${niceDay(today)}`, rows, summary: [], columns: [col('name', 'Item'), col('locationName', 'Place'), col('batchNo', 'Batch'), col('expiryDate', 'Expiry', 'date'), col('qtyMilli', 'In stock', 'qty'), col('unit', 'Unit')] };
      }
      case 'expiry': {
        const rows = (await this.stock.expiring(c, 60)).map((l) => ({ ...l, locationName: l.locationName ?? 'Shop', status: l.expiryDate < today ? 'Expired' : '' }));
        return { ...base, subtitle: `As on ${niceDay(today)}`, rows, summary: [], columns: [col('name', 'Item'), col('batchNo', 'Batch'), col('expiryDate', 'Expiry', 'date'), col('status', 'Status'), col('locationName', 'Place'), col('qtyMilli', 'In stock', 'qty'), col('unit', 'Unit')] };
      }
      case 'closings': {
        const rows = (await this.db.q(`SELECT d.day_date, d.opening_paise, d.cash_in_paise, d.cash_out_paise, d.expected_paise, d.counted_paise, d.counted_paise-d.expected_paise AS diff_paise, d.note, m.name AS by_name FROM khata.daily_closings d LEFT JOIN khata.members m ON m.business_id=d.business_id AND m.user_id=d.closed_by
          WHERE d.business_id=$1 AND d.voided_at IS NULL AND d.day_date BETWEEN $2 AND $3 ORDER BY d.day_date`, args));
        return { ...base, rows, totals: totals(rows, ['cashInPaise', 'cashOutPaise', 'diffPaise']), summary: [{ label: 'Extra or short', value: add(rows, 'diffPaise'), type: 'money' }],
          columns: [col('dayDate', 'Day', 'date'), col('openingPaise', 'Opening', 'money'), col('cashInPaise', 'Cash in', 'money'), col('cashOutPaise', 'Cash out', 'money'), col('expectedPaise', 'Expected', 'money'), col('countedPaise', 'Counted', 'money'), col('diffPaise', 'Difference', 'money'), col('note', 'Note'), col('byName', 'Closed by')] };
      }
      case 'cashbook': {
        const rows = await this.db.q(`SELECT entry_date, category, note, CASE mode WHEN 'CASH' THEN 'Cash' ELSE 'Online' END AS mode, CASE WHEN direction='IN' THEN amount_paise END AS in_paise, CASE WHEN direction='OUT' THEN amount_paise END AS out_paise
          FROM khata.cash_entries WHERE business_id=$1 AND voided_at IS NULL AND entry_date BETWEEN $2 AND $3 ORDER BY entry_date, created_at`, args);
        const t = totals(rows, ['inPaise', 'outPaise']);
        return { ...base, rows, totals: t, summary: [{ label: 'Money in', value: t.inPaise, type: 'money' }, { label: 'Money out', value: t.outPaise, type: 'money' }, { label: 'Net', value: t.inPaise - t.outPaise, type: 'money' }],
          columns: [col('entryDate', 'Date', 'date'), col('category', 'Category'), col('note', 'Details'), col('mode', 'Mode'), col('inPaise', 'In', 'money'), col('outPaise', 'Out', 'money')] };
      }
      case 'expenses': {
        const rows = await this.expenses(args);
        const t = totals(rows, ['amountPaise']);
        return { ...base, rows, totals: t, summary: [{ label: 'Total expenses', value: t.amountPaise, type: 'money' }], columns: [col('category', 'Category'), col('entryCount', 'Entries'), col('amountPaise', 'Amount', 'money')] };
      }
      case 'profit': {
        const s = (await this.db.one(`SELECT COALESCE(sum(${SIGN}*l.taxable_paise),0)::bigint AS sales_paise, COALESCE(sum(${SIGN}*round(l.cost_paise*l.qty_milli/1000.0)),0)::bigint AS cost_paise
          FROM khata.bill_lines l JOIN khata.bills b ON b.id=l.bill_id WHERE b.business_id=$1 AND b.cancelled_at IS NULL AND b.type IN ('SALE','SALE_RETURN') AND b.bill_date BETWEEN $2 AND $3`, args))!;
        const points = (await this.db.one(`SELECT COALESCE(sum(amount_paise),0)::bigint AS used_paise FROM khata.ledger_entries WHERE business_id=$1 AND voided_at IS NULL AND source='LOYALTY' AND entry_date BETWEEN $2 AND $3`, args))!.usedPaise;
        const ex = [...(await this.expenses(args)), ...(points ? [{ category: 'Loyalty points used', amountPaise: points }] : [])] as Row[];
        const gross = s.salesPaise - s.costPaise;
        const net = gross - add(ex, 'amountPaise');
        const rows = [{ line: 'Sales before GST, after returns', amount: s.salesPaise }, { line: 'Cost of items sold', amount: -s.costPaise }, { line: 'Gross profit', amount: gross }, ...ex.map((e) => ({ line: e.category, amount: -e.amountPaise })), { line: 'Net profit', amount: net }];
        return { ...base, rows, summary: [{ label: 'Gross profit', value: gross, type: 'money' }, { label: net < 0 ? 'Net loss' : 'Net profit', value: Math.abs(net), type: 'money' }], columns: [col('line', 'Particulars'), col('amount', 'Amount', 'money')] };
      }
      case 'staff': {
        const rows = (await this.staff.list(c, to)).map((e) => ({ name: e.name, mobile: e.mobile, present: String(e.month.present), half: String(e.month.half), absent: String(e.month.absent), leave: String(e.month.leave), salaryPaise: e.salaryPaise, per: e.salaryType === 'MONTHLY' ? 'Month' : 'Day', duePaise: e.duePaise }));
        return { ...base, subtitle: `Attendance for the month of ${niceDay(`${to.slice(0, 7)}-01`).slice(3)}, salary due as on ${niceDay(today)}`, rows, totals: totals(rows, ['duePaise']), summary: [],
          columns: [col('name', 'Name'), col('present', 'Present'), col('half', 'Half day'), col('absent', 'Absent'), col('leave', 'Paid leave'), col('salaryPaise', 'Salary', 'money'), col('per', 'Per'), col('duePaise', 'Salary due', 'money')] };
      }
      case 'month': {
        // Beside a whole month stands the month before; beside anything else, the same number of days before.
        const whole = from.endsWith('-01') && (to === addDays(monthDay(from, 1), -1) || (to === today && to.slice(0, 7) === from.slice(0, 7)));
        const span = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
        const was: [string, string] = whole ? [monthDay(from, -1), to === addDays(monthDay(from, 1), -1) ? addDays(from, -1) : monthDay(to, -1)] : [addDays(from, -span), addDays(from, -1)];
        const [a, b, best] = await Promise.all([this.figures(c.bid, from, to), this.figures(c.bid, ...was), this.bestSeller(c.bid, from, to)]);
        const net = (f: Row) => f.salesPaise - f.taxPaise - f.costPaise - f.expensePaise;
        const line = (label: string, get: (f: Row) => number) => ({ line: label, now: get(a), before: get(b), diff: get(a) - get(b) });
        return { ...base, subtitle: `${period}, beside ${niceDay(was[0])} to ${niceDay(was[1])}`,
          rows: [line('Sales after returns, with GST', (f) => f.salesPaise), line('Purchases after returns, with GST', (f) => f.buysPaise), line('Cost of items sold', (f) => f.costPaise), line('Expenses', (f) => f.expensePaise), line('Net profit', net),
            line('GST on sales', (f) => f.taxPaise), line('GST on purchases', (f) => f.buyTaxPaise), line('Money in, cash', (f) => f.cashInPaise), line('Money in, online', (f) => f.inPaise - f.cashInPaise), line('Money out', (f) => f.outPaise),
            line("You'll get at the end", (f) => f.getPaise), line("You'll give at the end", (f) => f.givePaise)],
          summary: [{ label: 'Sale bills', value: String(a.billCount), type: 'text' }, { label: 'New customers', value: String(a.partyCount), type: 'text' }, ...(best ? [{ label: 'Best seller', value: best, type: 'text' as const }] : [])],
          columns: [col('line', 'Particulars'), col('now', 'This period', 'money'), col('before', 'Before', 'money'), col('diff', 'Change', 'money')] };
      }
      case 'supplier-prices': {
        const rows = (await this.stock.supplierPrices(c, { from, to })).map((r) => ({ ...r, note: r.supplierCount > 1 && r.lastPaise === r.cheapestPaise ? 'Cheapest' : '' }));
        return { ...base, rows, summary: [], subtitle: `${period}, prices before GST`,
          columns: [col('name', 'Item'), col('partyName', 'Supplier'), col('lastPaise', 'Last price', 'money'), col('note', 'Note'), col('lastDate', 'Last bought', 'date'), col('lowestPaise', 'Lowest', 'money'), col('qtyMilli', 'Quantity', 'qty'), col('unit', 'Unit')] };
      }
      case 'hours': {
        const rows = await this.shifts.hours(c, from, to);
        return { ...base, rows, summary: [], columns: [col('name', 'Name'), col('days', 'Days with times'), col('hoursMilli', 'Hours', 'qty'), col('late', 'Came late'), col('open', 'Left without a time')] };
      }
      default: throw new NotFoundException('Report not found');
    }
  }

  /** The main figures of a stretch of days, for the monthly report and the weekly news. */
  async figures(bid: string, from: string, to: string): Promise<Row> {
    const sum = (types: string, what: string) => `COALESCE(sum(${SIGN}*(${what})) FILTER (WHERE b.type IN (${types})),0)::bigint`;
    const sale = `'SALE','SALE_RETURN'`, buy = `'PURCHASE','PURCHASE_RETURN'`, tax = 'b.cgst_paise+b.sgst_paise+b.igst_paise', args = [bid, from, to];
    const [bills, cost, money, owed, fresh] = await Promise.all([
      this.db.one(`SELECT ${sum(sale, 'b.total_paise')} AS sales_paise, ${sum(sale, tax)} AS tax_paise, ${sum(buy, 'b.total_paise')} AS buys_paise, ${sum(buy, tax)} AS buy_tax_paise, count(*) FILTER (WHERE b.type='SALE') AS bill_count FROM khata.bills b WHERE b.business_id=$1 AND b.cancelled_at IS NULL AND b.bill_date BETWEEN $2 AND $3`, args),
      this.db.one(`SELECT COALESCE(sum(${SIGN}*round(l.cost_paise*l.qty_milli/1000.0)),0)::bigint AS cost_paise FROM khata.bill_lines l JOIN khata.bills b ON b.id=l.bill_id WHERE b.business_id=$1 AND b.cancelled_at IS NULL AND b.type IN (${sale}) AND b.bill_date BETWEEN $2 AND $3`, args),
      this.db.one(`SELECT COALESCE(sum(amount_paise) FILTER (WHERE direction='IN'),0)::bigint AS in_paise, COALESCE(sum(amount_paise) FILTER (WHERE direction='IN' AND mode='CASH'),0)::bigint AS cash_in_paise, COALESCE(sum(amount_paise) FILTER (WHERE direction='OUT'),0)::bigint AS out_paise, COALESCE(sum(amount_paise) FILTER (WHERE ${IS_EXPENSE}),0)::bigint AS expense_paise
        FROM khata.cash_entries WHERE business_id=$1 AND voided_at IS NULL AND entry_date BETWEEN $2 AND $3`, args),
      this.db.one(`SELECT COALESCE(sum(greatest(x.bal,0)),0)::bigint AS get_paise, COALESCE(sum(greatest(-x.bal,0)),0)::bigint AS give_paise FROM (SELECT sum(${SIGNED}) AS bal FROM khata.ledger_entries e WHERE e.business_id=$1 AND e.voided_at IS NULL AND e.entry_date<=$2 GROUP BY e.party_id) x`, [bid, to]),
      this.db.one(`SELECT count(*) AS party_count FROM khata.parties WHERE business_id=$1 AND type='CUSTOMER' AND (created_at AT TIME ZONE 'Asia/Kolkata')::date BETWEEN $2 AND $3`, args),
    ]);
    const loyalty = (await this.db.one(`SELECT COALESCE(sum(amount_paise),0)::bigint AS used_paise FROM khata.ledger_entries WHERE business_id=$1 AND voided_at IS NULL AND source='LOYALTY' AND entry_date BETWEEN $2 AND $3`, args))!.usedPaise;
    return { ...bills, ...cost, ...money, ...owed, ...fresh, expensePaise: money!.expensePaise + loyalty };
  }
  async bestSeller(bid: string, from: string, to: string): Promise<string | undefined> {
    return (await this.db.one(`SELECT l.name FROM khata.bill_lines l JOIN khata.bills b ON b.id=l.bill_id WHERE b.business_id=$1 AND b.cancelled_at IS NULL AND b.type='SALE' AND b.bill_date BETWEEN $2 AND $3 GROUP BY l.item_id, l.name ORDER BY sum(l.taxable_paise) DESC, l.name LIMIT 1`, [bid, from, to]))?.name;
  }

  private expenses(args: unknown[]) {
    return this.db.q(`SELECT COALESCE(category,'Other') AS category, count(*) AS entry_count, sum(amount_paise)::bigint AS amount_paise FROM khata.cash_entries
      WHERE business_id=$1 AND voided_at IS NULL AND ${IS_EXPENSE} AND entry_date BETWEEN $2 AND $3 GROUP BY 1 ORDER BY 3 DESC`, args);
  }

  async saveHome(c: Ctx, d: HomeDto) {
    await this.db.q(`UPDATE khata.members SET home_cards=$3 WHERE business_id=$1 AND user_id=$2`, [c.bid, c.uid, d.cards]);
    return { cards: d.cards };
  }
  /** Home. Balances are always as of now; the chart and `period` follow the chosen days, the last 14 if none are. */
  async dashboard(c: Ctx, from?: string, to?: string) {
    const today = todayIST();
    to ??= today;
    const start = from ?? addDays(to, -13);
    if (start > to) throw new BadRequestException('The start date is after the end date');
    const span = Math.round((Date.parse(to) - Date.parse(start)) / 86_400_000) + 1;
    if (span > 731) throw new BadRequestException('Choose two years or less');
    const step = span > 92 ? 'month' : span > 31 ? 'week' : 'day';
    const [period, mine] = await Promise.all([this.figures(c.bid, start, to), this.db.one(`SELECT home_cards FROM khata.members WHERE business_id=$1 AND user_id=$2`, [c.bid, c.uid])]);
    const [owed, cash, attention, top, due, lowStock, sales, days, recent] = await Promise.all([
      this.core.parties(c, { limit: 1 }),
      this.core.cash(c, { from: today, to: today }),
      this.db.one(`SELECT (SELECT count(*) FROM khata.party_notes WHERE business_id=$1 AND done_at IS NULL AND follow_up_on<=$2) AS follow_up_count,
        (SELECT count(*) FROM khata.reminders r JOIN khata.parties p ON p.id=r.party_id WHERE r.business_id=$1 AND r.status='READY' AND p.balance_paise>0) AS reminder_count,
        (SELECT count(*) FROM khata.store_orders WHERE business_id=$1 AND status='NEW') AS order_count,
        (SELECT count(*) FROM khata.approvals WHERE business_id=$1 AND status='WAITING' AND $3) AS approval_count,
        (SELECT count(*) FROM khata.stock_levels v JOIN khata.stock_batches t ON t.id=v.batch_id WHERE v.business_id=$1 AND v.qty_milli>0 AND t.expiry_date<=$2::date+30) AS expiring_count,
        (SELECT count(*) FROM khata.repeats WHERE business_id=$1 AND NOT auto AND ended_at IS NULL AND next_on<=$2 AND $4)+(SELECT count(*) FROM khata.planned_payments WHERE business_id=$1 AND due_on<=$2 AND paid_at IS NULL AND cancelled_at IS NULL AND $4) AS to_pay_count,
        (SELECT count(*) FROM khata.payment_links WHERE business_id=$1 AND status='CHECK' AND $4) AS payment_check_count`, [c.bid, today, c.can.includes('approve'), c.can.includes('money')]),
      this.db.q(`${PARTY_SELECT} AND p.archived_at IS NULL AND p.balance_paise>0 ORDER BY p.balance_paise DESC LIMIT 5`, [c.bid]),
      this.db.q(`${PARTY_SELECT} AND p.archived_at IS NULL AND p.balance_paise>0 AND ${DUE_ON}<=$2 ORDER BY ${DUE_ON} LIMIT 8`, [c.bid, today]),
      this.db.q(`SELECT * FROM khata.items WHERE business_id=$1 AND archived_at IS NULL AND kind='PRODUCT' AND stock_milli<=low_stock_milli AND (low_stock_milli>0 OR stock_milli<0) ORDER BY lower(name) LIMIT 8`, [c.bid]),
      this.db.one(`SELECT COALESCE(sum(${SIGN}*total_paise) FILTER (WHERE bill_date=$2),0)::bigint AS today_paise, COALESCE(sum(${SIGN}*total_paise),0)::bigint AS month_paise
        FROM khata.bills b WHERE business_id=$1 AND cancelled_at IS NULL AND type IN ('SALE','SALE_RETURN') AND bill_date BETWEEN date_trunc('month',$2::date)::date AND $2::date`, [c.bid, today]),
      this.db.q(`SELECT greatest(d::date, $2::date) AS day_date, COALESCE(sum(amount_paise) FILTER (WHERE kind='GAVE'),0)::bigint AS gave_paise, COALESCE(sum(amount_paise) FILTER (WHERE kind='GOT'),0)::bigint AS got_paise
        FROM generate_series(date_trunc('${step}',$2::date),$3::date,'1 ${step}') d LEFT JOIN khata.ledger_entries e ON e.business_id=$1 AND e.voided_at IS NULL AND e.entry_date BETWEEN $2 AND $3 AND date_trunc('${step}',e.entry_date)=d GROUP BY 1 ORDER BY 1`, [c.bid, start, to]),
      this.db.q(`SELECT e.id, e.kind, e.amount_paise, e.entry_date, e.note, e.party_id, p.name AS party_name FROM khata.ledger_entries e JOIN khata.parties p ON p.id=e.party_id WHERE e.business_id=$1 AND e.voided_at IS NULL ORDER BY e.created_at DESC LIMIT 8`, [c.bid]),
    ]);
    return {
      getPaise: owed.getPaise, givePaise: owed.givePaise,
      cashInHandPaise: cash.cashInHandPaise, onlineBalancePaise: cash.onlineBalancePaise,
      todayInPaise: cash.cashInPaise + cash.onlineInPaise, todayOutPaise: cash.cashOutPaise + cash.onlineOutPaise,
      salesTodayPaise: sales!.todayPaise, salesMonthPaise: sales!.monthPaise, days, recent,
      top, due, lowStock, attention, cards: mine?.homeCards ?? HOME_CARDS,
      period: { from: start, to, step, salesPaise: period.salesPaise, inPaise: period.inPaise, outPaise: period.outPaise, expensePaise: period.expensePaise, billCount: period.billCount },
    };
  }
}
