import { collectorOf } from './collections';
import { referralAmount, referrerOf } from './referral-commissions';
import { istDate, type Period } from './period';
import type { Ticket } from './solutions.entities';

/** What a closed work item brought in and gave away. */
export type ClosedItem = Pick<Ticket, 'id' | 'ticketNumber' | 'ticketType' | 'customerName' | 'closedAt' | 'createdById' | 'assignedToId' | 'assignedToName' | 'referredById' | 'referredByName' | 'newPolicy' | 'cashback' | 'payment' | 'creditCardTicketData'> & { loanAmount?: number | null };
/** One dated amount outside the work items. `day` is YYYY-MM-DD. */
export interface Entry { day: string; category: string; amount: number }
export interface MonthEntries { expenses: Entry[]; otherIncome: Entry[]; sales: { day: string; amount: number; baseAmount: number }[] }

export interface PerformanceItem {
  ticketId: string; ticketNumber: string; customerName: string; type: string; closedAt: Date;
  /** The size of the business: premium, loan or card amount. */
  turnover: number;
  /** What Askus earned on it before giving anything away. Null when nobody entered the commission. */
  income: number | null;
  cashback: number; referral: number;
  /** Income less cashback and referral commission. */
  net: number;
  employeeId: string | null; partnerId: string | null; partnerName: string | null;
}
export interface Person { id: string | null; name: string; count: number; turnover: number; income: number; cashback: number; referral: number; net: number; items: PerformanceItem[] }

const r2 = (n: number) => Math.round(n * 100) / 100;
const sum = <T>(list: T[], f: (x: T) => number) => r2(list.reduce((n, x) => n + f(x), 0));
const isInsurance = (type: string) => type === 'Insurance' || type === 'NewInsurance';
const TYPES: Record<string, string> = { Insurance: 'Insurance', NewInsurance: 'Insurance', Loans: 'Loans', CCSwipe: 'Credit card', CCBillPayment: 'Credit card' };

export function performanceItem(t: ClosedItem): PerformanceItem {
  const p = t.newPolicy;
  const card = t.creditCardTicketData as { amount?: number; chargeAmount?: number } | null;
  const insurance = isInsurance(t.ticketType);
  const type = TYPES[t.ticketType] ?? 'Other';
  const turnover = insurance ? Number(p?.totalPremium ?? t.payment?.amount ?? 0) : type === 'Loans' ? Number(t.loanAmount ?? 0) : type === 'Credit card' ? Number(card?.amount ?? 0) : 0;
  // A lender's commission is not on the work item: it is entered with the other income.
  const income = insurance ? p?.totalCommission ?? null : type === 'Credit card' ? Number(card?.chargeAmount ?? 0) : 0;
  const cashback = Number((p?.hasCashback ? p.cashbackAmount : 0) || t.cashback?.customerAmount || 0);
  const referral = referralAmount(t);
  const partner = referrerOf(t);
  return {
    ticketId: t.id, ticketNumber: t.ticketNumber, customerName: t.customerName, type, closedAt: t.closedAt!, turnover, income, cashback, referral, net: r2((income ?? 0) - cashback - referral),
    employeeId: collectorOf(t), partnerId: partner?.id ?? null, partnerName: partner?.name ?? null,
  };
}

function totals(all: PerformanceItem[], e: MonthEntries, within: (day: string) => boolean) {
  const items = all.filter((i) => within(istDate(i.closedAt)));
  const mine = <T extends { day: string }>(list: T[]) => list.filter((x) => within(x.day));
  const sales = mine(e.sales);
  const workIncome = sum(items, (i) => i.income ?? 0);
  const productSales = sum(sales, (s) => s.baseAmount);
  const otherIncome = sum(mine(e.otherIncome), (x) => x.amount);
  const cashback = sum(items, (i) => i.cashback);
  const referral = sum(items, (i) => i.referral);
  const expenses = sum(mine(e.expenses), (x) => x.amount);
  const income = r2(workIncome + productSales + otherIncome);
  const spent = r2(cashback + referral + expenses);
  return { closed: items.length, turnover: r2(sum(items, (i) => i.turnover) + sum(sales, (s) => s.amount)), workIncome, productSales, otherIncome, income, cashback, referral, expenses, spent, net: r2(income - spent) };
}

function people(items: PerformanceItem[], key: (i: PerformanceItem) => { id: string | null; name: string } | null): Person[] {
  const map = new Map<string, Person>();
  for (const i of items) {
    const who = key(i);
    if (!who) continue;
    const k = who.id ?? who.name;
    let p = map.get(k);
    if (!p) map.set(k, p = { ...who, count: 0, turnover: 0, income: 0, cashback: 0, referral: 0, net: 0, items: [] });
    p.count++;
    for (const f of ['turnover', 'income', 'cashback', 'referral', 'net'] as const) p[f] = r2(p[f] + (i[f] ?? 0));
    p.items.push(i);
  }
  return [...map.values()];
}

const byCategory = (list: Entry[]) => {
  const m = new Map<string, number>();
  for (const x of list) m.set(x.category, r2((m.get(x.category) ?? 0) + x.amount));
  return [...m].map(([category, amount]) => ({ category, amount })).sort((a, b) => b.amount - a.amount);
};

/** The company's figures for the period, and month by month: the months before it when one month is shown, else those of the period itself. */
export function summariseCompany(closed: ClosedItem[], entries: MonthEntries, period: Period, months: string[], names: Map<string, string>) {
  const items = closed.map(performanceItem);
  const within = (day: string) => day >= period.from && day <= period.to;
  const mine = items.filter((i) => within(istDate(i.closedAt)));
  const types = ['Insurance', 'Loans', 'Credit card', 'Other'].map((type) => {
    const list = mine.filter((i) => i.type === type);
    return { type, count: list.length, turnover: sum(list, (i) => i.turnover), income: sum(list, (i) => i.income ?? 0) };
  }).filter((t) => t.count);
  return {
    month: period.key, ...totals(items, entries, within),
    // A chosen range is cut at its own first and last day, so the months add up to the figures above.
    trend: months.map((m) => ({ month: m, ...totals(items, entries, (day) => day.startsWith(m) && (period.isMonth || within(day))) })),
    types,
    expenseGroups: byCategory(entries.expenses.filter((x) => within(x.day))),
    employees: people(mine, (i) => ({ id: i.employeeId, name: i.employeeId ? names.get(i.employeeId) ?? 'Unknown' : 'Unassigned' })).sort((a, b) => b.net - a.net || b.count - a.count),
    partners: people(mine, (i) => (i.partnerName ? { id: i.partnerId, name: i.partnerName } : null)).sort((a, b) => b.count - a.count || b.turnover - a.turnover),
    // Their income is missing above until someone enters it.
    noCommission: mine.filter((i) => i.income == null),
  };
}
