export interface RenewalTitle { what: string; expires: string | null; vehicle: string; customer: string }

/** The parts of a renewal entry's title, as the server writes it (tickets.service.ts, leads.service.ts); null for any other meeting. */
export function parseRenewalTitle(title: string): RenewalTitle | null {
  const m = /^(Start renewal|Renewal follow-up|Renewal due)(?: \(policy expires ([^)]+)\))?: (.+?) — (.+)$/.exec(title);
  return m ? { what: m[1], expires: m[2] ?? null, vehicle: m[3], customer: m[4] } : null;
}
