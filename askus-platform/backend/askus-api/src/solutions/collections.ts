import { paymentBalance } from './payment-balance';
import type { Ticket } from './solutions.entities';
import type { TicketHistory } from './ticketing.entities';

export interface CollectionItem { ticketId: string; ticketNumber: string; customerName: string }
export interface Receipt extends CollectionItem { amount: number; at: Date }
export interface Due extends CollectionItem { netPayable: number; collected: number; remaining: number }
export interface PersonCollections { id: string | null; name: string; achieved: number; pending: number; receipts: Receipt[]; dues: Due[] }

/** A payment belongs to whoever the work item is assigned to, else whoever raised it. */
export const collectorOf = (t: Pick<Ticket, 'assignedToId' | 'createdById'>) => t.assignedToId || t.createdById || null;

const round2 = (n: number) => Math.round(n * 100) / 100;

/** What the customer still owes on work that is not closed or lost. */
export const owedOn = (t: Pick<Ticket, 'status' | 'ticketType' | 'payment' | 'newPolicy'>) =>
  (t.status === 'Closed' || t.status === 'Lost' ? 0 : paymentBalance(t.ticketType, t.payment, t.newPolicy).remaining);

/**
 * Per person: what came in during the period (each change to a work item's collected amount, so a correction
 * takes money back off) and what is still owed today on work that is not closed or lost.
 */
export function summariseCollections(changes: TicketHistory[], tickets: Ticket[], names: Map<string, string>) {
  const byId = new Map(tickets.map((t) => [t.id, t]));
  const people = new Map<string | null, PersonCollections>();
  const person = (id: string | null) => {
    let p = people.get(id);
    if (!p) people.set(id, p = { id, name: id ? names.get(id) ?? 'Unknown' : 'Unassigned', achieved: 0, pending: 0, receipts: [], dues: [] });
    return p;
  };
  const item = (t: Ticket) => ({ ticketId: t.id, ticketNumber: t.ticketNumber, customerName: t.customerName });

  for (const c of changes) {
    const t = byId.get(c.ticketId);
    const amount = round2(Number(c.newValue ?? 0) - Number(c.oldValue ?? 0));
    if (!t || !amount) continue;
    const p = person(collectorOf(t));
    p.achieved = round2(p.achieved + amount);
    p.receipts.push({ ...item(t), amount, at: c.changedAt });
  }
  for (const t of tickets) {
    const remaining = owedOn(t);
    if (remaining <= 0) continue;
    const { netPayable, collected } = paymentBalance(t.ticketType, t.payment, t.newPolicy);
    const p = person(collectorOf(t));
    p.pending = round2(p.pending + remaining);
    p.dues.push({ ...item(t), netPayable, collected, remaining });
  }

  const list = [...people.values()].sort((a, b) => b.achieved - a.achieved || b.pending - a.pending);
  return {
    achieved: round2(list.reduce((sum, p) => sum + p.achieved, 0)),
    pending: round2(list.reduce((sum, p) => sum + p.pending, 0)),
    people: list,
  };
}
