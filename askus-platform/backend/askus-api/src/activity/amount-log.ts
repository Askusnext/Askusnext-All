/** One amount that was entered (`from` null), changed, or removed (`to` null), as readable text. */
export interface AmountChange { field: string; from: string | null; to: string | null }

type Kind = 'money' | 'percent' | 'number' | 'text';
/** Which fields to compare: field name → [label, kind]. Kind is money unless stated. */
export type AmountSpec = Record<string, [label: string, kind?: Kind]>;
type Data = object | null | undefined;

export const rupees = (n: number) => `${n < 0 ? '-' : ''}₹${Math.abs(n).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;

function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  return typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : null;
}

function show(v: unknown, kind: Kind): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (kind === 'text') return String(v).slice(0, 200);
  const n = toNumber(v);
  if (n === null) return null;
  return kind === 'money' ? rupees(n) : kind === 'percent' ? `${n}%` : String(n);
}

/** An amount left at 0 when there was none before (a form default) is not something anyone entered. */
const nothing = (v: unknown) => v === null || v === undefined || v === '' || toNumber(v) === 0;

export function diffAmounts(prev: Data, next: Data, spec: AmountSpec, prefix = ''): AmountChange[] {
  const a = (prev ?? {}) as Record<string, unknown>;
  const b = (next ?? {}) as Record<string, unknown>;
  const out: AmountChange[] = [];
  for (const [key, [label, kind = 'money']] of Object.entries(spec)) {
    const [from, to] = [show(a[key], kind), show(b[key], kind)];
    if (from === to || (nothing(a[key]) && nothing(b[key]))) continue;
    out.push({ field: `${prefix}${label}`, from, to });
  }
  return out;
}

const MONEY_WORDS = new Set([
  'amount', 'premium', 'commission', 'cashback', 'gst', 'idv', 'tds', 'margin', 'price', 'cost', 'fare', 'fee', 'fees', 'charge', 'charges',
  'salary', 'emi', 'income', 'balance', 'discount', 'deductible', 'payable', 'receivable', 'refund', 'expense',
]);
const wordsOf = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase().split(' ').filter(Boolean);
export const labelOf = (key: string) => {
  const s = wordsOf(key).map((w) => (['gst', 'idv', 'tds', 'emi', 'pf', 'esi', 'pt', 'lop'].includes(w) ? w.toUpperCase() : w)).join(' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** For free-form data: the fields whose own name says they hold money or a percentage, and that hold a number. */
export function diffNamedAmounts(prev: Data, next: Data, prefix = ''): AmountChange[] {
  const spec: AmountSpec = {};
  for (const [key, v] of [...Object.entries(prev ?? {}), ...Object.entries(next ?? {})]) {
    if (toNumber(v) === null) continue;
    const words = wordsOf(key);
    if (words.includes('percent') || words.includes('pct')) spec[key] = [labelOf(key), 'percent'];
    else if (words.some((w) => MONEY_WORDS.has(w))) spec[key] = [labelOf(key)];
  }
  return diffAmounts(prev, next, spec, prefix);
}

export function describeAmount({ field, from, to }: AmountChange): string {
  if (from === null) return `entered ${field}: ${to}`;
  if (to === null) return `removed ${field} (was ${from})`;
  return `changed ${field} from ${from} to ${to}`;
}
