import type { Priority, TicketStatus, TicketType } from '../types';
import { STAFF_KEYS, authFetch } from './session';

export interface PendingItem {
  id: string; ticketNumber: string; title: string; ticketType: TicketType; status: TicketStatus; priority: Priority;
  customer: string; mobile: string; vehicle: string | null; vehicleName: string | null; insurer: string | null;
  /** The policy being renewed runs out on `expiry`; `newExpiry` is the new policy's, once entered. */
  expiry: string | null; newExpiry: string | null; dueDate: string | null; notes: string | null; createdAt: string; resolvedAt: string | null; assignedTo: string | null; referredBy: string | null;
  /** What still has to be done before it can be completed (or, once resolved, closed). */
  blocker: string | null;
}
export interface FollowUp {
  id: string; vehicle: string; customer: string; mobile: string; insurer: string | null; expiry: string | null; partner: string | null;
  openId: string | null; handledBy: string | null; done: boolean;
}
export interface PendingWork { day: string; items: PendingItem[];
  /** Resolved work waiting for this Admin or Super Admin to close it; empty for everyone else. */
  toClose: PendingItem[]; followUps: FollowUp[];
  /** False for an Askus Partner: the Askus team completes their customers' work items. */
  canComplete: boolean }

export const pendingWorkApi = {
  mine: () => authFetch<PendingWork>(STAFF_KEYS, '/pending-work'),
  followUp: (id: string, done: boolean) => authFetch(STAFF_KEYS, `/pending-work/follow-ups/${id}`, { method: 'PUT', body: { done } }),
};
