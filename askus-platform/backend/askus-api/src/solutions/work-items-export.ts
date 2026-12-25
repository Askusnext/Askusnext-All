import ExcelJS from 'exceljs';
import { paymentBalance } from './payment-balance';
import { policyExpiry } from './policy-expiry';
import type { Ticket, TicketType } from './solutions.entities';

const TYPE_LABEL: Record<TicketType, string> = {
  Insurance: 'Insurance', NewInsurance: 'New Insurance', Loans: 'Loans', CCBillPayment: 'Credit Card Bill Payment', CCSwipe: 'Credit Card Swipe',
  O2Taxi: 'O2 Taxi', General: 'General', DailyActivity: 'Daily Activity', Support: 'Support', Payment: 'Payment', Office: 'Office', Other: 'Other',
};
const STATUSES = ['Open', 'InProgress', 'AwaitingResponse', 'Reopened', 'Resolved', 'Closed'] as const;
const STATUS_LABEL: Record<string, string> = { InProgress: 'In progress', AwaitingResponse: 'Awaiting response' };

const dayIst = (d?: Date | string | null) => (d ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(d)) : null);
/** A calendar day as an Excel date, so the column sorts and filters as dates. */
const excelDay = (iso?: string | null) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? new Date(`${iso.slice(0, 10)}T00:00:00Z`) : null);

interface Column { head: string; width?: number; kind?: 'money' | 'date' | 'text'; value: (t: Ticket) => ExcelJS.CellValue | undefined }

function sheet(wb: ExcelJS.Workbook, name: string, columns: Column[], tickets: Ticket[]) {
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', xSplit: 1, ySplit: 1 }] });
  ws.columns = columns.map((c) => ({
    header: c.head, width: c.width ?? (c.kind === 'date' ? 13 : c.kind === 'money' ? 15 : 18),
    style: c.kind === 'money' ? { numFmt: '#,##0.00' } : c.kind === 'date' ? { numFmt: 'dd/mm/yyyy' } : {},
  }));
  const head = ws.getRow(1);
  head.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  head.alignment = { vertical: 'middle', wrapText: true };
  for (let i = 1; i <= columns.length; i++) head.getCell(i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1A2B63' } };
  for (const t of tickets) ws.addRow(columns.map((c) => c.value(t) ?? null));
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
  if (tickets.length && columns.some((c) => c.kind === 'money')) {
    const last = tickets.length + 1;
    const total = ws.addRow(columns.map((c, i) => {
      if (i === 0) return 'Total';
      if (c.kind !== 'money') return null;
      const col = ws.getColumn(i + 1).letter;
      return { formula: `SUM(${col}2:${col}${last})`, result: tickets.reduce((s, t) => s + Number(c.value(t) ?? 0), 0) };
    }));
    total.font = { bold: true };
  }
}

/** One month's work items as a workbook: a summary, every work item, and the money side of the insurance ones. */
export async function workItemsXlsx(month: string, tickets: Ticket[], names: Map<string, string>): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'AskUs Solutions';
  const balance = (t: Ticket) => paymentBalance(t.ticketType, t.payment, t.newPolicy);
  const insurance = tickets.filter((t) => t.ticketType === 'Insurance');

  const sum = wb.addWorksheet('Summary');
  sum.addRow([`Work items created in ${month.slice(5)}/${month.slice(0, 4)}`]).font = { bold: true, size: 14 };
  sum.addRow([]);
  sum.addRow(['Type', ...STATUSES.map((s) => STATUS_LABEL[s] ?? s), 'Total']).font = { bold: true };
  const counts = (list: Ticket[]) => [...STATUSES.map((s) => list.filter((t) => t.status === s).length), list.length];
  for (const type of Object.keys(TYPE_LABEL) as TicketType[]) {
    const list = tickets.filter((t) => t.ticketType === type);
    if (list.length) sum.addRow([TYPE_LABEL[type], ...counts(list)]);
  }
  sum.addRow(['Total', ...counts(tickets)]).font = { bold: true };
  sum.addRow([]);
  sum.addRow(['Insurance', 'Amount (INR)']).font = { bold: true };
  const add = (label: string, of: (t: Ticket) => number | undefined | null) => {
    sum.addRow([label, insurance.reduce((s, t) => s + Number(of(t) ?? 0), 0)]).getCell(2).numFmt = '#,##0.00';
  };
  add('Total premium', (t) => t.newPolicy?.totalPremium);
  add('Collected from customers', (t) => balance(t).collected);
  add('Still to collect', (t) => balance(t).remaining);
  add('Total commission', (t) => t.newPolicy?.totalCommission);
  add('Cashback', (t) => balance(t).cashback);
  add('Referral commission', (t) => (t.newPolicy?.isReferral ? t.newPolicy.referralCommission : 0));
  sum.columns.forEach((c, i) => { c.width = i === 0 ? 30 : 18; });

  const common: Column[] = [
    { head: 'Work item', width: 14, value: (t) => t.ticketNumber },
    { head: 'Created on', kind: 'date', value: (t) => excelDay(dayIst(t.createdAt)) },
  ];
  const customer: Column[] = [
    { head: 'Customer', width: 26, value: (t) => t.customerName },
    { head: 'Mobile', value: (t) => t.customerMobile },
    { head: 'Vehicle number', value: (t) => t.vehicleRegNo },
  ];
  sheet(wb, 'Work items', [
    ...common,
    { head: 'Type', value: (t) => TYPE_LABEL[t.ticketType] ?? t.ticketType },
    { head: 'Title', width: 34, value: (t) => t.title },
    ...customer,
    { head: 'Vehicle', width: 22, value: (t) => t.vehicleName },
    { head: 'Status', value: (t) => STATUS_LABEL[t.status] ?? t.status },
    { head: 'Priority', width: 11, value: (t) => t.priority },
    { head: 'Assigned to', width: 22, value: (t) => t.assignedToName },
    { head: 'Created by', width: 22, value: (t) => (t.createdById ? names.get(t.createdById) : t.raisedByCustomer ? 'Customer' : null) },
    { head: 'Referred by', width: 22, value: (t) => t.referredByName },
    { head: 'Policy expiry', kind: 'date', value: (t) => excelDay(policyExpiry(t)) },
    { head: 'Net payable', kind: 'money', value: (t) => balance(t).netPayable },
    { head: 'Collected', kind: 'money', value: (t) => balance(t).collected },
    { head: 'Pending', kind: 'money', value: (t) => balance(t).remaining },
    { head: 'Resolved on', kind: 'date', value: (t) => excelDay(dayIst(t.resolvedAt)) },
    { head: 'Closed on', kind: 'date', value: (t) => excelDay(dayIst(t.closedAt)) },
  ], tickets);

  sheet(wb, 'Insurance', [
    ...common, ...customer,
    { head: 'Status', value: (t) => STATUS_LABEL[t.status] ?? t.status },
    { head: 'Assigned to', width: 22, value: (t) => t.assignedToName },
    { head: 'Insurer', width: 26, value: (t) => t.newPolicy?.insurer },
    { head: 'Cover', width: 22, value: (t) => t.newPolicy?.coverType },
    { head: 'Policy number', width: 24, value: (t) => t.newPolicy?.policyNumber },
    { head: 'Start date', kind: 'date', value: (t) => excelDay(t.newPolicy?.startDate) },
    { head: 'Expiry date', kind: 'date', value: (t) => excelDay(t.newPolicy?.expiryDate) },
    { head: 'IDV', kind: 'money', value: (t) => t.newPolicy?.idv },
    { head: 'Net premium', kind: 'money', value: (t) => t.newPolicy?.netPremium },
    { head: 'GST', kind: 'money', value: (t) => t.newPolicy?.gst },
    { head: 'Total premium', kind: 'money', value: (t) => t.newPolicy?.totalPremium },
    { head: 'Cashback', kind: 'money', value: (t) => balance(t).cashback },
    { head: 'Net payable', kind: 'money', value: (t) => balance(t).netPayable },
    { head: 'Collected', kind: 'money', value: (t) => balance(t).collected },
    { head: 'Pending', kind: 'money', value: (t) => balance(t).remaining },
    { head: 'Customer paid by', value: (t) => t.newPolicy?.customerPayMode ?? t.payment?.paymentMode },
    { head: 'Total commission', kind: 'money', value: (t) => t.newPolicy?.totalCommission },
    { head: 'Referral partner', width: 22, value: (t) => (t.newPolicy?.isReferral ? t.newPolicy.referralPartnerName : null) ?? t.referredByName },
    { head: 'Referral commission', kind: 'money', value: (t) => (t.newPolicy?.isReferral ? t.newPolicy.referralCommission : null) },
  ], insurance);

  return Buffer.from(await wb.xlsx.writeBuffer());
}
