import type { Ticket } from './solutions.entities';

/**
 * When the policy of an insurance work item runs out. It starts with the expiry of the policy being renewed; once the new
 * policy's own expiry is saved in New Policy Details, that takes over. Resolving or closing writes the final date into
 * `policy`, where it can still be corrected, so from then on that one counts. The web app has the same rule.
 */
export function policyExpiry(t: Pick<Ticket, 'status' | 'policy' | 'newPolicy'>): string {
  const [old, issued] = [t.policy?.expiryDate, t.newPolicy?.expiryDate];
  return (['Resolved', 'Closed'].includes(t.status) ? old || issued : issued || old) || '';
}

/** The same rule in SQL, for the tickets row called `t` in the query. Empty when there is no date. */
export const policyExpirySql = (t: string) => {
  const old = `NULLIF(${t}.policy ->> 'expiryDate', '')`;
  const issued = `NULLIF(${t}.new_policy ->> 'expiryDate', '')`;
  return `(CASE WHEN ${t}.status IN ('Resolved','Closed') THEN COALESCE(${old}, ${issued}, '') ELSE COALESCE(${issued}, ${old}, '') END)`;
};
