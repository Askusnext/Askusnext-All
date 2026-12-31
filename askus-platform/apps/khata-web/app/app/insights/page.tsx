'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type KeyboardEvent, useState } from 'react';
import { niceDay, qty, rupees, shiftDay, today } from '@/lib/format';
import { useGet } from '@/lib/shop';
import { Empty, Figures, Load, PageHead, Range, Tabs, cx } from '@/lib/ui';

interface Insights { from: string; to: string; step: 'day' | 'week' | 'month'; salesPaise: number; salesBeforePaise: number; billCount: number; customerCount: number; cashPaise: number; onlinePaise: number; days: { startDate: string; salesPaise: number }[]; ageing: { label: string; amountPaise: number; partyCount: number }[]; customers: { id: string; name: string; salesPaise: number; billCount: number }[]; best: { id: string | null; name: string; unit: string; qtyMilli: number; salesPaise: number; marginPaise: number }[]; slow: { id: string; name: string; unit: string; stockMilli: number; valuePaise: number; lastDate: string | null }[] }
type Span = '30' | '90' | '365' | 'own';
export default function InsightsPage() {
  const params = useSearchParams(), from = params.get('from'), to = params.get('to');
  const [span, setSpan] = useState<Span>(from && to ? 'own' : '30');
  const [r, setR] = useState({ from: from ?? shiftDay(today(), -29), to: to ?? today() });
  const pick = (s: Span) => { setSpan(s); if (s !== 'own') setR({ from: shiftDay(today(), 1 - Number(s)), to: today() }); };
  const q = useGet<Insights>(r.from && r.to && r.from <= r.to ? `/insights?${new URLSearchParams(r)}` : null);
  const d = q.data;
  const change = d?.salesBeforePaise ? Math.round(((d.salesPaise - d.salesBeforePaise) * 100) / Math.abs(d.salesBeforePaise)) : null;
  const owed = d?.ageing.reduce((s, a) => s + a.amountPaise, 0) ?? 0;
  return <><PageHead title="Insights" /><Tabs label="Period" value={span} onChange={pick} options={[['30', 'Last 30 days'], ['90', 'Last 90 days'], ['365', 'Last year'], ['own', 'Choose dates']]} />
    {span === 'own' && <div className="mt-4"><Range from={r.from} to={r.to} set={(from, to) => setR({ from, to })} /></div>}
    <div className="mt-6"><Load q={q}>{d && <div className="space-y-10">
      <section><p className="text-muted">Sales</p><p className="figure mt-1 text-[clamp(2.25rem,6vw,3.5rem)]">{rupees(d.salesPaise)}</p><p className="mt-2">{change === null ? 'No sales in the same number of days before, to compare with.' : change === 0 ? 'Same as the same number of days before.' : <><b className="font-semibold">{Math.abs(change)}% {change > 0 ? 'more' : 'less'}</b> than the same number of days before ({rupees(d.salesBeforePaise)}).</>}</p>
        <SalesChart days={d.days} step={d.step} /></section>
      <Figures rows={[['Sale bills', d.billCount.toLocaleString('en-IN')], ['Average bill', rupees(d.billCount ? Math.round(d.salesPaise / d.billCount / 100) * 100 : 0)], ['Collected in cash', rupees(d.cashPaise)], ['Collected online', rupees(d.onlinePaise)]]} />
      <section><h2 className="text-lg font-semibold">How old the dues are</h2><p className="mb-4 text-muted">{owed ? `${rupees(owed)} is owed to you today. Payments are counted against the oldest amounts first.` : 'Nobody owes you anything today.'}</p>
        {owed > 0 && <Bars rows={d.ageing.map((a) => ({ key: a.label, name: a.label, note: a.partyCount ? `${a.partyCount} ${a.partyCount === 1 ? 'customer' : 'customers'}` : '', value: a.amountPaise }))} color="bg-gave" />}</section>
      <div className="grid grid-cols-1 gap-x-12 gap-y-10 xl:grid-cols-2">
        <section><h2 className="mb-3 text-lg font-semibold">Best customers</h2>{d.customers.length ? <Bars rows={d.customers.map((c) => ({ key: c.id, name: c.name, note: `${c.billCount} ${c.billCount === 1 ? 'bill' : 'bills'}`, value: c.salesPaise, href: `/app/khata?id=${c.id}` }))} /> : <p className="text-muted">Bills made for a customer show here. Walk-in sales do not.</p>}</section>
        <section><h2 className="mb-3 text-lg font-semibold">Best sellers</h2>{d.best.length ? <Bars rows={d.best.map((i) => ({ key: i.id ?? i.name, name: i.name, note: `${qty(i.qtyMilli)} ${i.unit}, margin ${rupees(i.marginPaise)}`, value: i.salesPaise, href: i.id ? `/app/items?id=${i.id}` : undefined }))} /> : <p className="text-muted">What you sell shows here.</p>}</section></div>
      <section><h2 className="text-lg font-semibold">Not selling</h2><p className="mb-2 text-muted">In stock, but not sold for 30 days or more. The amount is what you paid for it.</p>{d.slow.length ? <ul className="border-b border-line">{d.slow.map((i) => <li key={i.id} className="border-t border-line"><Link href={`/app/items?id=${i.id}`} className="flex justify-between gap-4 py-2.5 hover:underline"><span><span translate="no" className="block font-medium">{i.name}</span><span className="text-sm text-muted">{qty(i.stockMilli)} {i.unit}, {i.lastDate ? `last sold ${niceDay(i.lastDate)}` : 'never sold'}</span></span><b className="money">{rupees(i.valuePaise)}</b></Link></li>)}</ul> : <Empty title="Everything is moving" />}</section>
    </div>}</Load></div></>;
}
/** Names with a bar under each, longest first or in the order given. */
function Bars({ rows, color = 'bg-body/75' }: { rows: { key: string; name: string; note: string; value: number; href?: string }[]; color?: string }) {
  const most = Math.max(...rows.map((r) => r.value), 1);
  return <ul className="space-y-3">{rows.map((r) => { const body = <><span className="flex items-baseline justify-between gap-4"><span className="min-w-0 truncate"><span translate="no" className="font-medium">{r.name}</span>{r.note && <span className="ml-2 text-sm text-muted">{r.note}</span>}</span><b className="money">{rupees(r.value)}</b></span><span aria-hidden className={cx('mt-1.5 block h-2 rounded-r', color)} style={{ width: `${Math.max(0, (r.value / most) * 100)}%`, minWidth: r.value > 0 ? 3 : 0 }} /></>; return <li key={r.key}>{r.href ? <Link href={r.href} className="block hover:underline">{body}</Link> : body}</li>; })}</ul>;
}
function SalesChart({ days, step }: { days: Insights['days']; step: Insights['step'] }) {
  const [at, setAt] = useState<number | null>(null);
  const up = Math.max(...days.map((d) => d.salesPaise), 0), down = Math.max(...days.map((d) => -d.salesPaise), 0), all = up + down || 1;
  const name = (d: string) => (step === 'month' ? niceDay(d, { month: 'long', year: 'numeric' }) : step === 'week' ? `Week from ${niceDay(d, { day: 'numeric', month: 'short' })}` : niceDay(d, { weekday: 'long', day: 'numeric', month: 'short' }));
  const key = (e: KeyboardEvent) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setAt((i) => Math.min(days.length - 1, Math.max(0, (i ?? days.length) + (e.key === 'ArrowLeft' ? -1 : 1)))); } };
  return <figure className="mt-6"><figcaption className="mb-3 flex justify-between gap-4 font-medium" aria-live="polite"><span>{at === null ? `Sales by ${step}` : name(days[at].startDate)}</span>{at !== null && <b className="money">{rupees(days[at].salesPaise)}</b>}</figcaption>
    <div tabIndex={0} role="group" aria-label={`Sales by ${step}. Use the left and right arrow keys to read each one.`} onKeyDown={key} onBlur={() => setAt(null)} onPointerLeave={() => setAt(null)} className="relative flex h-44 rounded-md"><span aria-hidden className="absolute inset-x-0 h-px bg-muted" style={{ top: `${(up / all) * 100 || 100}%` }} />
      {days.map((d, i) => <div key={d.startDate} aria-hidden onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)} className={cx('relative flex-1 rounded', at === i && 'bg-paper')}><span className={cx('absolute left-1/2 w-[max(calc(100%-4px),2px)] max-w-6 -translate-x-1/2', at === i ? 'bg-body' : 'bg-body/75', d.salesPaise >= 0 ? 'rounded-t' : 'rounded-b')} style={d.salesPaise >= 0 ? { bottom: `${(down / all) * 100}%`, height: `${(d.salesPaise / all) * 100}%` } : { top: `${(up / all) * 100}%`, height: `${(-d.salesPaise / all) * 100}%` }} /></div>)}</div>
    <div aria-hidden className="mt-2 flex justify-between text-sm text-muted"><span>{niceDay(days[0]?.startDate, { day: 'numeric', month: 'short' })}</span><span>{niceDay(days.at(-1)?.startDate, { day: 'numeric', month: 'short' })}</span></div>
    <div className="sr-only"><table><caption>Sales by {step}</caption><tbody>{days.map((d) => <tr key={d.startDate}><th>{name(d.startDate)}</th><td>{rupees(d.salesPaise)}</td></tr>)}</tbody></table></div></figure>;
}
