import ExcelJS from 'exceljs';
import type { Ticket } from '../src/solutions/solutions.entities';
import { workItemsXlsx } from '../src/solutions/work-items-export';

const ticket = (over: Partial<Ticket>) => ({
  ticketNumber: 'TKT-1', ticketType: 'Insurance', title: 'Renewal', status: 'Open', priority: 'Medium', customerName: 'Ravi', customerMobile: '9', createdById: 'u1',
  createdAt: new Date('2026-12-01T20:00:00Z'), payment: { amount: 0, paymentStatus: 'Pending' }, policy: null, newPolicy: null, ...over,
}) as Ticket;

it('lists every work item, and adds up the insurance money', async () => {
  const buffer = await workItemsXlsx('2026-12', [
    ticket({ newPolicy: { insurer: 'Digit', totalPremium: 1000, totalCommission: 90, hasCashback: true, cashbackAmount: 100 }, payment: { amount: 0, paymentStatus: 'Pending', collectedAmount: 600 } }),
    ticket({ ticketNumber: 'TKT-2', ticketType: 'Support', customerName: '=1+1' }),
  ], new Map([['u1', 'Asha']]));
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer as never);
  const cell = (sheet: string, head: string, row: number) => {
    const ws = wb.getWorksheet(sheet)!;
    return ws.getRow(row).getCell((ws.getRow(1).values as unknown[]).indexOf(head)).value;
  };
  expect(wb.worksheets.map((w) => w.name)).toEqual(['Summary', 'Work items', 'Insurance']);
  expect(cell('Work items', 'Created by', 2)).toBe('Asha');
  expect(cell('Work items', 'Created on', 2)).toEqual(new Date('2026-12-02T00:00:00Z')); // the day in India
  expect(cell('Work items', 'Customer', 3)).toBe('=1+1'); // text, never a formula
  expect(cell('Insurance', 'Pending', 2)).toBe(300);
  expect(cell('Insurance', 'Total commission', 3)).toMatchObject({ result: 90 });
});

it('makes a file for a month with nothing in it', async () => {
  expect((await workItemsXlsx('2026-01', [], new Map())).length).toBeGreaterThan(0);
});
