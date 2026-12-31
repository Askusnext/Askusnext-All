import { locale } from './lang';

export const APP_NAME = 'Askus Khata';

export const rupees = (paise: number) =>
  `${paise < 0 ? '-' : ''}₹${(Math.abs(paise) / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 })}`;

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
export const shiftDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const niceDay = (day?: string | null, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) =>
  day ? new Date(`${day.slice(0, 10)}T00:00:00Z`).toLocaleDateString(locale(), { numberingSystem: 'latn', ...opts, timeZone: 'UTC' }) : '';

const one = (s: string) => { const [a, b = ''] = s.split('.'); return Number(a || 0) * 100 + Number(b.padEnd(2, '0')); };
/** "1,250.50" or "200+45.5-10" to whole paise, or null if it is not an amount. Never goes through a float. */
export function toPaise(input: string): number | null {
  const s = input.replace(/[,\s₹]/g, '');
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})([+-](\d+(\.\d{0,2})?|\.\d{1,2}))*$/.test(s)) return null;
  const total = (s.match(/[+-]?[\d.]+/g) ?? []).reduce((sum, p) => sum + (p[0] === '-' ? -one(p.slice(1)) : one(p.replace('+', ''))), 0);
  return total >= 0 ? total : null;
}
export const fromPaise = (p?: number | null) => (p ? String(p / 100) : '');
/** Quantities have up to three decimals and are stored as thousandths. */
export function toMilli(input: string): number | null {
  const m = /^(\d*)(?:\.(\d{0,3}))?$/.exec(input.trim());
  return m && input.trim() && input.trim() !== '.' ? Number(m[1] || 0) * 1000 + Number((m[2] ?? '').padEnd(3, '0')) : null;
}
export const qty = (milli: number) => (milli / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 });

export interface TaxInput { qtyMilli: number; pricePaise: number; discountPaise: number; taxInclusive: boolean; gstBps: number }
/** Same sums as backend/src/khata/tax.ts. Only for the live preview: the server works out the saved bill itself. */
export function taxLine(l: TaxInput, interstate: boolean) {
  const net = Math.round((l.qtyMilli * l.pricePaise) / 1000) - l.discountPaise;
  const base = l.taxInclusive ? 10000 + l.gstBps : 10000;
  const tax = interstate ? Math.round((net * l.gstBps) / base) : 2 * Math.round((net * l.gstBps) / (2 * base));
  const taxablePaise = l.taxInclusive ? net - tax : net;
  return { taxablePaise, taxPaise: tax, totalPaise: taxablePaise + tax };
}

/** Same as backend/src/khata/tax.ts: what a coupon takes off, and how that is spread over the lines. */
export const couponOff = (k: { percentBps: number | null; amountPaise: number | null; maxPaise: number | null }, totalPaise: number) => { const off = k.percentBps ? Math.round((totalPaise * k.percentBps) / 10000) : k.amountPaise ?? 0; return Math.min(off, k.maxPaise ?? off, totalPaise); };
export function couponShares(lines: { netPaise: number; totalPaise: number; taxInclusive: boolean; gstBps: number }[], offPaise: number) {
  let left = offPaise, rest = lines.reduce((s, l) => s + l.totalPaise, 0);
  return lines.map((l) => {
    const share = rest ? Math.round((left * l.totalPaise) / rest) : 0;
    left -= share; rest -= l.totalPaise;
    return Math.min(l.netPaise, l.taxInclusive ? share : Math.round((share * 10000) / (10000 + l.gstBps)));
  });
}

export const STATES: [string, string][] = Object.entries({
  '01': 'Jammu and Kashmir', '02': 'Himachal Pradesh', '03': 'Punjab', '04': 'Chandigarh', '05': 'Uttarakhand', '06': 'Haryana', '07': 'Delhi', '08': 'Rajasthan', '09': 'Uttar Pradesh',
  '10': 'Bihar', '11': 'Sikkim', '12': 'Arunachal Pradesh', '13': 'Nagaland', '14': 'Manipur', '15': 'Mizoram', '16': 'Tripura', '17': 'Meghalaya', '18': 'Assam', '19': 'West Bengal',
  '20': 'Jharkhand', '21': 'Odisha', '22': 'Chhattisgarh', '23': 'Madhya Pradesh', '24': 'Gujarat', '26': 'Dadra and Nagar Haveli and Daman and Diu', '27': 'Maharashtra', '29': 'Karnataka',
  '30': 'Goa', '31': 'Lakshadweep', '32': 'Kerala', '33': 'Tamil Nadu', '34': 'Puducherry', '35': 'Andaman and Nicobar Islands', '36': 'Telangana', '37': 'Andhra Pradesh', '38': 'Ladakh',
}).sort((a, b) => a[1].localeCompare(b[1]));
export const GST_RATES = [0, 25, 300, 500, 1200, 1800, 2800, 4000];
export const UNITS = ['pcs', 'kg', 'g', 'l', 'ml', 'm', 'box', 'pack', 'dozen', 'bag', 'hour', 'day'];
