import { summariseCollections } from '../src/solutions/collections';

const ticket = (id: string, over: Record<string, unknown> = {}) => ({
  id, ticketNumber: id, customerName: 'C', ticketType: 'CCSwipe', status: 'Open', createdById: 'u1', assignedToId: null,
  payment: { amount: 1000, paymentStatus: 'Pending' }, ...over,
}) as never;
const change = (ticketId: string, from: number, to: number) => ({ ticketId, oldValue: String(from), newValue: String(to), changedAt: new Date() }) as never;

describe('payment collections by person', () => {
  it('nets the month\'s changes and lists what open work still owes, under the assignee', () => {
    const report = summariseCollections(
      [change('a', 0, 600), change('a', 600, 400), change('b', 0, 1000)],
      [
        ticket('a', { payment: { amount: 1000, collectedAmount: 400 } }),
        ticket('b', { assignedToId: 'u2', status: 'Closed', payment: { amount: 1000, collectedAmount: 1000 } }),
        ticket('c', { assignedToId: 'u2', payment: { amount: 500, cashbackAmount: 100 } }),
      ],
      new Map([['u1', 'Asha'], ['u2', 'Bala']]),
    );
    expect(report).toMatchObject({ achieved: 1400, pending: 1000 });
    expect(report.people.map((p) => [p.name, p.achieved, p.pending])).toEqual([['Bala', 1000, 400], ['Asha', 400, 600]]);
    expect(report.people[0].dues).toEqual([expect.objectContaining({ ticketId: 'c', remaining: 400 })]);
  });

  it('leaves closed work out of pending even if nothing was recorded on it', () => {
    expect(summariseCollections([], [ticket('old', { status: 'Closed' })], new Map()).people).toEqual([]);
  });
});
