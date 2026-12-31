'use client';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import { Suspense } from 'react';
import { ApiError, api } from '@/lib/api';
import { APP_NAME, qty, rupees } from '@/lib/format';
import { RateBox } from '@/lib/stars';
import type { Rating } from '@/lib/types';
import { Load, btn, cx } from '@/lib/ui';

interface Order { number: string; status: 'NEW' | 'ACCEPTED' | 'READY' | 'DONE' | 'REJECTED'; address: string | null; lines: { name: string; unit: string; qtyMilli: number; totalPaise: number }[]; deliveryPaise: number; couponCode: string | null; totalPaise: number; shopName: string; shopPhone: string | null; upiUrl: string | null; rating: Rating | null }
/** The buyer's page for one order. It refreshes itself until the order is finished. */
function Track() {
  const token = useSearchParams().get('t') ?? '';
  const q = useQuery<Order, ApiError>({ queryKey: ['order', token], queryFn: () => api('GET', `/public/orders/${encodeURIComponent(token || '0')}`), retry: false, refetchInterval: (x) => (x.state.data && ['NEW', 'ACCEPTED', 'READY'].includes(x.state.data.status) ? 20_000 : false) });
  const d = q.data;
  const steps = d ? ([['NEW', 'Order sent'], ['ACCEPTED', `${d.shopName} accepted it`], ['READY', d.address ? 'On the way to you' : 'Ready to collect'], ['DONE', d.address ? 'Delivered' : 'Collected']] as const) : [];
  const at = steps.findIndex(([s]) => s === d?.status);
  return <div className="min-h-dvh bg-paper"><main className="mx-auto max-w-xl bg-white pb-10 sm:my-6 sm:rounded-2xl sm:shadow-page"><Load q={q}>{d && <><header className="border-b border-line p-6"><p className="text-muted">Order {d.number} at</p><h1 className="text-2xl font-semibold">{d.shopName}</h1></header>
    <section className="p-6">{d.status === 'REJECTED' ? <><p className="text-xl font-semibold">{d.shopName} could not take this order</p><p className="mt-1 text-muted">Nothing is owed. Call them to know more.</p></>
      : <ol aria-label="Progress" className="border-l-2 border-body">{steps.map(([s, word], i) => <li key={s} aria-current={i === at ? 'step' : undefined} className={cx('relative py-2.5 pl-6', i > at && 'text-muted')}><span aria-hidden className={cx('absolute top-1/2 -left-[9px] size-4 -translate-y-1/2 rounded-full border-2 border-body', i < at ? 'bg-body' : i === at ? 'bg-marigold' : 'bg-white')} /><span className={cx(i === at && 'text-xl font-semibold')}>{word}</span>{i === 0 && at === 0 && <span className="block text-muted">Waiting for {d.shopName} to accept. This page updates by itself.</span>}</li>)}</ol>}</section>
    {d.status === 'DONE' && <div className="mx-6 mb-6 rounded-xl bg-paper p-5"><RateBox path={`/public/orders/${encodeURIComponent(token)}/rating`} shop={d.shopName} mine={d.rating} /></div>}
    <section className="px-6"><ul className="border-y border-line py-2 tabular-nums">{d.lines.map((l) => <li key={l.name} className="flex justify-between gap-4 py-1"><span translate="no">{l.name}, {qty(l.qtyMilli)} {l.unit}</span><span>{rupees(l.totalPaise)}</span></li>)}{d.couponCode && <li className="flex justify-between py-1"><span>Coupon {d.couponCode}</span><span>{rupees(d.totalPaise - d.deliveryPaise - d.lines.reduce((s, l) => s + l.totalPaise, 0))}</span></li>}{d.deliveryPaise > 0 && <li className="flex justify-between py-1"><span>Delivery</span><span>{rupees(d.deliveryPaise)}</span></li>}</ul><p className="flex items-baseline justify-between py-4"><span className="font-semibold">Total</span><span className="figure text-4xl">{rupees(d.totalPaise)}</span></p>
      {d.upiUrl && <div className="flex flex-wrap items-center gap-5 rounded-xl bg-paper p-5"><div className="hidden rounded-lg bg-white p-2 sm:block"><QRCodeSVG value={d.upiUrl} size={132} title="UPI payment QR code" /></div><div><a href={d.upiUrl} className={btn('ink')}>Pay by UPI</a><p className="mt-2 max-w-64 text-sm text-muted">The money goes straight to {d.shopName}. They check their bank to confirm it, so this page does not show it as paid.</p></div></div>}
      {d.address && <p className="mt-4">Deliver to {d.address}</p>}</section>
    <p className="p-6 text-sm text-muted">{d.shopPhone && <>Questions? Call <a className="underline" href={`tel:${d.shopPhone}`}>{d.shopPhone}</a>. </>}Keep this page’s link to check your order. Made with {APP_NAME}.</p></>}</Load></main></div>;
}
export default function Page() { return <Suspense><Track /></Suspense>; }
