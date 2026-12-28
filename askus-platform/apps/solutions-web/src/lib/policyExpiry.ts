import dayjs from 'dayjs';
import type { Ticket } from '../types';

/**
 * When the policy of an insurance work item runs out: the old policy's expiry until the new policy's own is saved in New
 * Policy Details. Resolving or closing writes the final date into `policy`, so from then on that one counts. Mirrors the backend.
 */
export function policyExpiry(t: Pick<Ticket, 'status' | 'newPolicy'> & { policy?: { expiryDate?: string } | null }): string {
  const [old, issued] = [t.policy?.expiryDate, t.newPolicy?.expiryDate];
  return (['Resolved', 'Closed'].includes(t.status) ? old || issued : issued || old) || '';
}

/** Calendar days until a YYYY-MM-DD date: 0 on the day itself, negative once it has passed. */
export const daysToExpiry = (date: string) => dayjs(date.slice(0, 10)).diff(dayjs().startOf('day'), 'day');

/** The last day of the policy being renewed. Finishing the work puts the new policy's dates in `policy`; the old one is kept beside it. */
export function previousExpiryOf(t: Pick<Ticket, 'status' | 'policy'>): string | undefined {
  const p = t.policy;
  if (!p || p.dummyValues || p.insuranceStatus === 'NewPolicy') return undefined;
  return p.previousExpiryDate || (['Resolved', 'Closed'].includes(t.status) ? undefined : p.expiryDate) || undefined;
}
