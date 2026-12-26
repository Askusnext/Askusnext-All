import dayjs from 'dayjs';
import type { CompanyItem, CompanyPerformance, CompanyPerson, StaffPerformance, StaffPerformancePerson } from '../src/types';

/** A made-up month for the Company Performance page. */
export function companyReport(period: string): CompanyPerformance {
  const month = period.split('_').at(-1)!.slice(0, 7);
  const item = (n: number, more: Partial<CompanyItem> = {}): CompanyItem => ({ ticketId: `t${n}`, ticketNumber: `TKT-010${n}`, customerName: 'Mani', type: 'Insurance', closedAt: `${month}-10T06:00:00Z`, turnover: 12000, income: 3000, cashback: 900, referral: 700, net: 1400, ...more });
  const person = (name: string, count: number, net: number): CompanyPerson => ({ id: name, name, count, turnover: count * 12000, income: net * 2, cashback: net / 2, referral: net / 2, net, items: [item(1)] });
  const totals = (m: string, income: number, spent: number) => ({ month: m, closed: 38, turnover: 912000, workIncome: income - 12000, productSales: 7000, otherIncome: 5000, income, cashback: 21000, referral: 14000, expenses: spent - 35000, spent, net: income - spent });
  const now = totals(month, 146000, 105000);
  return {
    ...now, month: period,
    trend: [[62000, 71000], [84000, 69000], [91000, 88000], [120000, 92000], [133000, 97000]].map(([a, b], i) => totals(dayjs(`${month}-01`).subtract(5 - i, 'month').format('YYYY-MM'), a, b)).concat(now),
    types: [{ type: 'Insurance', count: 30, turnover: 412000, income: 126000 }, { type: 'Credit card', count: 8, turnover: 500000, income: 8000 }],
    expenseGroups: [['Employee salary', 42000], ['Office rent', 15000], ['Advertisement', 8000], ['Petty cash', 5000]].map(([category, amount]) => ({ category: category as string, amount: amount as number })),
    employees: [person('Ravi', 16, 38000), person('Priya', 12, 26000), person('Sam', 7, 9000), person('Unassigned', 3, -800)],
    partners: [person('Kumar', 9, 11000), person('Bala Insurance Consultancy', 4, 5200)],
    noCommission: [item(5, { income: null }), item(6, { income: null })],
    collected: 384000, pending: 27500,
    entries: [{ id: 'e1', kind: 'OUT', entryDate: `${month}-01`, category: 'Office rent', amount: 15000, party: 'Owner', notes: null, createdByName: 'Boss', updatedByName: null }],
    categories: { OUT: ['Office rent', 'Employee salary', 'Advertisement'], IN: ['Loan commission'] },
  };
}

/** A made-up month for the Performance page. */
export function staffReport(period: string): StaffPerformance {
  const month = period.split('_').at(-1)!.slice(0, 7);
  const items = [{ ticketId: 't1', ticketNumber: 'TKT-0101', customerName: 'Mani', type: 'Insurance', closedAt: `${month}-10T06:00:00Z`, business: 12000 }];
  const person = (id: string, name: string, group: StaffPerformancePerson['group'], closed: number, more: Partial<StaffPerformancePerson> = {}): StaffPerformancePerson =>
    ({ id, name, code: `AS${id}`, group, experienceYears: null, created: closed + 3, closed, open: 4, business: closed * 12000, collected: 0, earned: 0, targets: null, items, ...more });
  const product = (label: string, target: number, achieved: number) => ({ label, target, achieved, percent: Math.min(100, Math.round((achieved / target) * 100)) });
  return { month: period, people: [
    person('1', 'Ravi', 'Employee', 16, { collected: 184000 }), person('2', 'Priya', 'Employee', 12, { collected: 121500 }), person('3', 'Sam', 'Employee', 0),
    person('4', 'Kumar', 'Partner', 9, { earned: 16500, targets: { months: 1, percent: 34, met: 1, count: 4, products: [product('Motor Insurance', 350000, 460000), product('Personal Loan', 650000, 230000), product('Vehicle Loan', 500000, 0), product('Home Loan', 3000000, 0)] } }),
    person('5', 'Bala', 'Freelancer', 4, { earned: 1200 }),
  ] };
}
