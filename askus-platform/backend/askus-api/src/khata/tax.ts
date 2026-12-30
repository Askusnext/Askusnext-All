export interface TaxInput { qtyMilli: number; pricePaise: number; discountPaise: number; taxInclusive: boolean; gstBps: number }
export interface TaxLine { grossPaise: number; taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; totalPaise: number }

/** GST for one line. Within a state the tax is split into two equal halves; across states it is all IGST. */
export function taxLine(l: TaxInput, interstate: boolean): TaxLine {
  const grossPaise = Math.round((l.qtyMilli * l.pricePaise) / 1000);
  const net = grossPaise - l.discountPaise;
  const base = l.taxInclusive ? 10000 + l.gstBps : 10000;
  const igstPaise = interstate ? Math.round((net * l.gstBps) / base) : 0;
  const half = interstate ? 0 : Math.round((net * l.gstBps) / (2 * base));
  const tax = igstPaise + 2 * half;
  const taxablePaise = l.taxInclusive ? net - tax : net;
  return { grossPaise, taxablePaise, cgstPaise: half, sgstPaise: half, igstPaise, totalPaise: taxablePaise + tax };
}

/**
 * Spreads what a coupon takes off the bill over its lines, by what each one comes to. Returns the discount to add to each line,
 * on the same footing as its price: a line priced before GST gets the part before GST, so the customer pays less by the full value.
 */
export function couponShares(lines: { netPaise: number; totalPaise: number; taxInclusive: boolean; gstBps: number }[], offPaise: number): number[] {
  let left = offPaise, rest = lines.reduce((s, l) => s + l.totalPaise, 0);
  return lines.map((l) => {
    const share = rest ? Math.round((left * l.totalPaise) / rest) : 0;
    left -= share;
    rest -= l.totalPaise;
    return Math.min(l.netPaise, l.taxInclusive ? share : Math.round((share * 10000) / (10000 + l.gstBps)));
  });
}
/** What a coupon takes off a bill of this size, GST included. */
export function couponOff(k: { percentBps: number | null; amountPaise: number | null; maxPaise: number | null }, totalPaise: number) {
  const off = k.percentBps ? Math.round((totalPaise * k.percentBps) / 10000) : k.amountPaise ?? 0;
  return Math.min(off, k.maxPaise ?? off, totalPaise);
}

/** Financial year of a day, e.g. 2026-04-01 -> 26-27. */
export function financialYear(day: string) {
  const [y, m] = day.split('-').map(Number);
  const start = m >= 4 ? y : y - 1;
  return `${String(start).slice(2)}-${String(start + 1).slice(2)}`;
}
