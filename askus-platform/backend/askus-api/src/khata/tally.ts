import { Injectable } from '@nestjs/common';
import { Db, Row } from './common/db';
import { addDays, todayIST } from './common/util';
import { Ctx } from './access';
import { SIGNED } from './core.service';
import { STATES } from './gst-return';
import { financialYear } from './tax';

const x = (s: unknown) => String(s ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const tag = (n: string, v: unknown) => (v === null || v === undefined || v === '' ? '' : `<${n}>${x(v)}</${n}>`);
const rs = (p: number) => (p / 100).toFixed(2);
const wrap = (report: string, body: string[]) => Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n<ENVELOPE><HEADER><TALLYREQUEST>Import Data</TALLYREQUEST></HEADER><BODY><IMPORTDATA><REQUESTDESC><REPORTNAME>${report}</REPORTNAME></REQUESTDESC><REQUESTDATA>\n${body.map((b) => `<TALLYMESSAGE xmlns:UDF="TallyUDF">${b}</TALLYMESSAGE>`).join('\n')}\n</REQUESTDATA></IMPORTDATA></BODY></ENVELOPE>\n`, 'utf8');

/** The shop's own accounts, and the group in Tally each belongs to. Cash is there in every Tally company. */
const OWN: Record<string, string> = {
  Bank: 'Bank Accounts', Sales: 'Sales Accounts', Purchase: 'Purchase Accounts', CGST: 'Duties & Taxes', SGST: 'Duties & Taxes', IGST: 'Duties & Taxes', 'Round off': 'Indirect Expenses', 'Walk-in customers': 'Sundry Debtors', Salaries: 'Indirect Expenses', 'Cash short or extra': 'Indirect Expenses',
  'Points given': 'Indirect Expenses', Owner: 'Capital Account', Loan: 'Loans (Liability)', 'Khata without cash': 'Suspense A/c',
};
/** Cashbook kinds that are not plain income or expense. */
const KINDS: Record<string, string> = { 'Cash sale': 'Sales', 'Owner added money': 'Owner', 'Owner withdrawal': 'Owner', 'Loan taken': 'Loan', 'Loan repayment': 'Loan', 'Bank deposit': 'Bank', Purchase: 'Purchase' };
const group = (r: Row) => (r.direction === 'IN' ? 'Indirect Incomes' : 'Indirect Expenses');
const TYPE: Record<string, [string, 1 | -1, string]> = { SALE: ['Sales', 1, 'Sales'], SALE_RETURN: ['Credit Note', -1, 'Sales'], PURCHASE: ['Purchase', -1, 'Purchase'], PURCHASE_RETURN: ['Debit Note', 1, 'Purchase'] };

/** The books as two files TallyPrime can import: first the accounts, then what happened. Totals only; items are named in the note of each entry. */
@Injectable()
export class TallyService {
  constructor(private readonly db: Db) {}

  /** From the start of this financial year unless asked otherwise. */
  range(q: { from?: string; to?: string }) {
    const to = q.to ?? todayIST(), y = `20${financialYear(to).slice(0, 2)}`;
    return { from: q.from ?? `${y}-04-01`, to };
  }
  /** Every account has one name in both files. Two customers with the same name are told apart by their number. */
  private async names(c: Ctx) {
    const parties = await this.db.q(`SELECT id, type, name, mobile, address, gstin, state_code FROM khata.parties WHERE business_id=$1 ORDER BY created_at, id`, [c.bid]);
    const used = new Set(['cash', ...Object.keys(OWN).map((n) => n.toLowerCase())]), names = new Map<string, string>();
    const free = (want: string, more?: string | null) => { let n = want; for (let i = 0; used.has(n.toLowerCase()); i++) n = i || !more ? `${want} ${i + 2}` : `${want} ${more}`; used.add(n.toLowerCase()); return n; };
    for (const p of parties) names.set(p.id, free(p.name.replace(/\s+/g, ' ').trim(), p.mobile?.slice(-4)));
    const cats = await this.db.q(`SELECT DISTINCT direction, category FROM khata.cash_entries WHERE business_id=$1 AND voided_at IS NULL AND source='MANUAL' ORDER BY 1,2`, [c.bid]);
    const other = new Map<string, { name: string; group: string }>();
    for (const r of cats) if (!KINDS[r.category ?? '']) other.set(`${r.direction}|${r.category ?? ''}`, { name: free(r.category ?? (r.direction === 'IN' ? 'Other income' : 'Other expenses'), r.direction === 'IN' ? 'income' : 'expense'), group: group(r) });
    return { parties, names, other };
  }

  async masters(c: Ctx, q: { from?: string; to?: string }): Promise<Buffer> {
    const { from } = this.range(q), { parties, names, other } = await this.names(c);
    // What each one owed when the period began. A balance typed in when a customer was added has no entry in Tally, so it belongs here too.
    const before = new Map((await this.db.q(`SELECT e.party_id, sum(${SIGNED})::bigint AS owed_paise FROM khata.ledger_entries e WHERE e.business_id=$1 AND e.voided_at IS NULL AND (e.entry_date<$2 OR e.source='OPENING') GROUP BY 1`, [c.bid, from])).map((r) => [r.partyId, r.owedPaise as number]));
    const cash = (await this.db.one(`SELECT COALESCE(sum(CASE direction WHEN 'IN' THEN amount_paise ELSE -amount_paise END) FILTER (WHERE mode='CASH'),0)::bigint AS cash_paise, COALESCE(sum(CASE direction WHEN 'IN' THEN amount_paise ELSE -amount_paise END) FILTER (WHERE mode='ONLINE'),0)::bigint AS bank_paise FROM khata.cash_entries WHERE business_id=$1 AND voided_at IS NULL AND entry_date<$2`, [c.bid, from]))!;
    const ledger = (name: string, parent: string, more = '', debit = 0, action = 'Create') => `<LEDGER NAME="${x(name)}" ACTION="${action}"><NAME>${x(name)}</NAME><PARENT>${x(parent)}</PARENT>${more}${debit ? `<OPENINGBALANCE>${rs(-debit)}</OPENINGBALANCE>` : ''}</LEDGER>`;
    return wrap('All Masters', [
      ...(cash.cashPaise ? [ledger('Cash', 'Cash-in-Hand', '', cash.cashPaise, 'Alter')] : []),
      ...Object.entries(OWN).map(([n, g]) => ledger(n, g, '', n === 'Bank' ? cash.bankPaise : 0)), ...[...other.values()].map((o) => ledger(o.name, o.group)),
      ...parties.map((p) => ledger(names.get(p.id)!, p.type === 'CUSTOMER' ? 'Sundry Debtors' : 'Sundry Creditors',
        `<ISBILLWISEON>Yes</ISBILLWISEON>${tag('MAILINGNAME', p.name)}${p.address ? `<ADDRESS.LIST TYPE="String">${p.address.split(/\r?\n/).map((a: string) => tag('ADDRESS', a.trim())).join('')}</ADDRESS.LIST>` : ''}<COUNTRYNAME>India</COUNTRYNAME>${tag('LEDSTATENAME', STATES[p.stateCode ?? p.gstin?.slice(0, 2) ?? ''])}${tag('LEDGERMOBILE', p.mobile?.slice(3))}<GSTREGISTRATIONTYPE>${p.gstin ? 'Regular' : 'Unregistered'}</GSTREGISTRATIONTYPE>${tag('PARTYGSTIN', p.gstin)}`, before.get(p.id) ?? 0)),
    ]);
  }

  async vouchers(c: Ctx, q: { from?: string; to?: string }): Promise<Buffer> {
    const { from, to } = this.range(q), { names, other } = await this.names(c), at = [c.bid, from, to];
    const [bills, lines, cash, dry] = await Promise.all([
      this.db.q(`SELECT id, type, number, reference_no, party_id, party_name, bill_date, taxable_paise, cgst_paise, sgst_paise, igst_paise, round_off_paise, total_paise, notes FROM khata.bills WHERE business_id=$1 AND type<>'ESTIMATE' AND cancelled_at IS NULL AND bill_date BETWEEN $2 AND $3 ORDER BY bill_date, created_at, id`, at),
      this.db.q(`SELECT l.bill_id, string_agg(l.name || ' x ' || trim_scale(l.qty_milli/1000.0)::text || ' ' || l.unit, ', ' ORDER BY l.position) AS what FROM khata.bill_lines l JOIN khata.bills b ON b.id=l.bill_id WHERE b.business_id=$1 AND b.cancelled_at IS NULL AND b.bill_date BETWEEN $2 AND $3 GROUP BY 1`, at),
      this.db.q(`SELECT e.id, e.direction, e.mode, e.amount_paise, e.entry_date, e.category, e.note, e.source, COALESCE(l.party_id, b.party_id) AS party_id, b.number AS bill_number, b.type AS bill_type FROM khata.cash_entries e LEFT JOIN khata.ledger_entries l ON l.id=e.ledger_entry_id LEFT JOIN khata.bills b ON b.id=e.bill_id
        WHERE e.business_id=$1 AND e.voided_at IS NULL AND e.entry_date BETWEEN $2 AND $3 ORDER BY e.entry_date, e.created_at, e.id`, at),
      this.db.q(`SELECT id, kind, amount_paise, entry_date, note, source, party_id FROM khata.ledger_entries WHERE business_id=$1 AND voided_at IS NULL AND bill_id IS NULL AND mode IS NULL AND source IN ('MANUAL','LOYALTY') AND entry_date BETWEEN $2 AND $3 ORDER BY entry_date, created_at, id`, at),
    ]);
    const what = new Map(lines.map((l) => [l.billId, l.what as string]));
    /** Amounts are given as debits. In Tally's file a debit is written with a minus. */
    const voucher = (id: string, kind: string, day: string, party: string, note: string, rows: [string, number, string?][], more = '') => `<VOUCHER REMOTEID="askus-khata-${id}" VCHTYPE="${kind}" ACTION="Create" OBJVIEW="Accounting Voucher View"><DATE>${day.replace(/-/g, '')}</DATE><EFFECTIVEDATE>${day.replace(/-/g, '')}</EFFECTIVEDATE><VOUCHERTYPENAME>${kind}</VOUCHERTYPENAME>${more}<PARTYLEDGERNAME>${x(party)}</PARTYLEDGERNAME><PERSISTEDVIEW>Accounting Voucher View</PERSISTEDVIEW>${tag('NARRATION', note.slice(0, 1000))}${rows.filter(([, v]) => v).map(([name, debit, bill], i) => `<ALLLEDGERENTRIES.LIST><LEDGERNAME>${x(name)}</LEDGERNAME><ISDEEMEDPOSITIVE>${debit > 0 ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>${i ? '' : '<ISPARTYLEDGER>Yes</ISPARTYLEDGER>'}<AMOUNT>${rs(-debit)}</AMOUNT>${bill ? `<BILLALLOCATIONS.LIST>${tag('NAME', bill)}<BILLTYPE>${rows.length > 2 ? 'New Ref' : 'Agst Ref'}</BILLTYPE><AMOUNT>${rs(-debit)}</AMOUNT></BILLALLOCATIONS.LIST>` : ''}</ALLLEDGERENTRIES.LIST>`).join('')}</VOUCHER>`;
    const who = (id: string | null) => (id && names.get(id)) || 'Walk-in customers';
    const out: { day: string; xml: string }[] = [];
    for (const b of bills) {
      const [kind, s, account] = TYPE[b.type];
      out.push({ day: b.billDate, xml: voucher(b.id, kind, b.billDate, who(b.partyId), [what.get(b.id), b.partyId ? null : b.partyName, b.notes].filter(Boolean).join('. '),
        [[who(b.partyId), s * b.totalPaise, b.number], [account, -s * b.taxablePaise], ['CGST', -s * b.cgstPaise], ['SGST', -s * b.sgstPaise], ['IGST', -s * b.igstPaise], ['Round off', -s * b.roundOffPaise]], `${tag('VOUCHERNUMBER', b.number)}${tag('REFERENCE', b.type === 'PURCHASE' ? b.referenceNo ?? b.number : b.referenceNo)}`) });
    }
    for (const e of cash) {
      const money = e.mode === 'CASH' ? 'Cash' : 'Bank', s = e.direction === 'IN' ? 1 : -1;
      const against = e.source === 'STAFF' ? 'Salaries' : e.source === 'CLOSING' ? 'Cash short or extra' : e.source === 'MANUAL' ? KINDS[e.category ?? ''] ?? other.get(`${e.direction}|${e.category ?? ''}`)!.name : who(e.partyId);
      // Money put in the bank moves between two accounts of the shop's own. One paid online already is in the bank.
      if (against === money) continue;
      out.push({ day: e.entryDate, xml: voucher(e.id, against === 'Bank' ? 'Contra' : s > 0 ? 'Receipt' : 'Payment', e.entryDate, against, [e.category, e.billNumber, e.note].filter(Boolean).join('. '), [[against, -s * e.amountPaise, e.billNumber], [money, s * e.amountPaise]]) });
    }
    for (const e of dry) {
      const s = e.kind === 'GAVE' ? 1 : -1;
      out.push({ day: e.entryDate, xml: voucher(e.id, 'Journal', e.entryDate, who(e.partyId), e.note ?? 'Written in the khata without cash', [[who(e.partyId), s * e.amountPaise], [e.source === 'LOYALTY' ? 'Points given' : 'Khata without cash', -s * e.amountPaise]]) });
    }
    return wrap('Vouchers', out.sort((a, b) => a.day.localeCompare(b.day)).map((v) => v.xml));
  }
  async view(c: Ctx, q: { from?: string; to?: string }) {
    const r = this.range(q);
    const n = await this.db.one(`SELECT (SELECT count(*) FROM khata.parties WHERE business_id=$1) AS party_count, (SELECT count(*) FROM khata.bills WHERE business_id=$1 AND type<>'ESTIMATE' AND cancelled_at IS NULL AND bill_date BETWEEN $2 AND $3) AS bill_count,
      (SELECT count(*) FROM khata.cash_entries WHERE business_id=$1 AND voided_at IS NULL AND entry_date BETWEEN $2 AND $3) AS cash_count, (SELECT count(*) FROM khata.ledger_entries WHERE business_id=$1 AND voided_at IS NULL AND bill_id IS NULL AND mode IS NULL AND source IN ('MANUAL','LOYALTY') AND entry_date BETWEEN $2 AND $3) AS dry_count`, [c.bid, r.from, r.to]);
    return { ...r, ...n, before: addDays(r.from, -1) };
  }
}
