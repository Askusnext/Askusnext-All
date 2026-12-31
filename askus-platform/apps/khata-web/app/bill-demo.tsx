'use client';
import { useState } from 'react';
import { rupees, taxLine } from '@/lib/format';
import { Icon } from '@/lib/icon';
import { Choice, cx } from '@/lib/ui';

const ITEMS = [{ name: 'Rice, 25 kg bag', price: 145000, stock: 40 }, { name: 'Cooking oil, 1 litre', price: 16500, stock: 96 }];
/** One bill and the three books it changes, worked out with the same tax sums as the app. */
export function BillDemo() {
  const [n, setN] = useState([1, 2]);
  const [paid, setPaid] = useState<'yes' | 'no'>('no');
  const lines = ITEMS.map((i, k) => taxLine({ qtyMilli: n[k] * 1000, pricePaise: i.price, discountPaise: 0, taxInclusive: false, gstBps: 500 }, false));
  const tax = lines.reduce((s, l) => s + l.taxPaise, 0);
  const total = Math.round(lines.reduce((s, l) => s + l.totalPaise, 0) / 100) * 100;
  const set = (k: number, v: number) => setN(n.map((x, i) => (i === k ? Math.min(ITEMS[k].stock, Math.max(0, v)) : x)));
  const step = 'grid size-9 cursor-pointer place-items-center rounded-lg border border-line hover:bg-paper text-lg';
  return (
    <div className="rounded-2xl bg-white p-5 shadow-page sm:p-7">
      <div className="mb-3 flex items-baseline justify-between"><p className="text-lg font-semibold">Bill for Lakshmi</p><p className="text-[15px] text-muted">GST 5%</p></div>
      {ITEMS.map((i, k) => <div key={i.name} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line py-3"><span className="min-w-36 flex-1"><b translate="no" className="block font-medium">{i.name}</b><span className="text-[15px] text-muted">{rupees(i.price)} each</span></span>
        <span className="flex items-center gap-1"><button type="button" aria-label={`One less ${i.name}`} className={step} onClick={() => set(k, n[k] - 1)}>−</button><b className="money w-9 text-center">{n[k]}</b><button type="button" aria-label={`One more ${i.name}`} className={step} onClick={() => set(k, n[k] + 1)}>+</button></span><span className="money ml-auto w-24 text-right">{rupees(lines[k].taxablePaise)}</span></div>)}
      <div className="flex justify-between border-t border-line py-2 text-[15px] text-muted"><span>CGST and SGST</span><span className="tabular-nums">{rupees(tax)}</span></div>
      <div className="flex items-baseline justify-between border-t-2 border-body pt-3 pb-4"><span className="font-semibold">Total</span><span className="figure text-4xl">{rupees(total)}</span></div>
      <Choice label="Paid" value={paid} onChange={setPaid} options={[['no', 'Pay later'], ['yes', 'Paid in cash']]} />
      <dl className="mt-4 rounded-xl bg-paper px-4 py-1 text-[15px]" aria-live="polite">{([
        ['khata', 'Lakshmi’s khata', paid === 'no' && total ? `${rupees(total)} more to get` : 'No change', paid === 'no' && !!total],
        ['box', 'Rice in stock', `${ITEMS[0].stock - n[0]} bags`, n[0] > 0],
        ['cash', 'Cash in hand', paid === 'yes' && total ? `${rupees(total)} more` : 'No change', paid === 'yes' && !!total],
      ] as const).map(([icon, k, v, on]) => <div key={k} className="flex items-center gap-3 border-t border-line py-2.5 first:border-0"><Icon name={icon} className="text-petrol" /><dt className="flex-1">{k}</dt><dd className={cx(on ? 'font-semibold' : 'text-muted')}>{v}</dd></div>)}</dl>
    </div>
  );
}
