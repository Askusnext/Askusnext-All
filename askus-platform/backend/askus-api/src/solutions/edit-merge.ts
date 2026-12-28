/**
 * Two people with the same work item open: what each of them changed is kept, and only a detail both changed, differently,
 * is a clash. `base` is what the person had on screen when they started, `now` what is saved, `mine` what they send.
 */
export interface Clash { field: string; now: unknown }

/** Worked out by the server from an id, or not a detail at all. */
const DERIVED = new Set(['id', 'ticketId', 'createdAt', 'updatedAt', 'staffPayerName', 'referralPartnerName']);
const blank = (v: unknown) => v == null || v === '' || v === false || (Array.isArray(v) && !v.length);

/** JSON with its keys in order: Postgres does not keep the order they were sent in. */
export const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x)
  ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))) : x)) ?? 'null';

export const sameValue = (a: unknown, b: unknown): boolean => (blank(a) && blank(b)) || stable(a) === stable(b)
  // A decimal column comes back as text.
  || (typeof a !== typeof b && !blank(a) && !blank(b) && typeof a !== 'object' && typeof b !== 'object' && Number(a) === Number(b));

export const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);

/** `seen`: what the form showed at the start where that is not what was saved, such as a value it suggested. */
export function mergeFields(now: Record<string, unknown>, base: Record<string, unknown>, mine: Record<string, unknown>, seen: Record<string, unknown> = {}) {
  const merged = { ...mine };
  const clashes: Clash[] = [];
  for (const k of new Set([...Object.keys(now), ...Object.keys(base), ...Object.keys(mine)])) {
    if (DERIVED.has(k) || sameValue(now[k], base[k]) || sameValue(mine[k], now[k])) continue;
    if (sameValue(mine[k], base[k]) || (k in seen && sameValue(mine[k], seen[k]))) merged[k] = typeof now[k] === 'string' && typeof (mine[k] ?? base[k]) === 'number' ? Number(now[k]) : now[k];
    else clashes.push({ field: k, now: now[k] });
  }
  return { merged, clashes };
}

const NAMES: Record<string, string> = { idv: 'IDV', gst: 'GST', ncbPercent: 'NCB %', newIdv: 'IDV', referredById: 'referred by', assignedToId: 'assigned to', referralPartnerId: 'referral partner', staffPayerId: 'employee who paid' };
export const clashText = (c: Clash) => {
  const name = NAMES[c.field] ?? c.field.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  const shown = blank(c.now) ? 'now empty' : typeof c.now === 'object' || /Id$/.test(c.field) ? '' : `now ${String(c.now === true ? 'yes' : c.now).slice(0, 60)}`;
  return shown ? `${name} (${shown})` : name;
};
