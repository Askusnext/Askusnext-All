'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { when } from '@/lib/bell';
import { fromPaise, qty, rupees, toPaise } from '@/lib/format';
import { useGet, useSave, useShop } from '@/lib/shop';
import type { StoreOrder } from '@/lib/types';
import { AmountInput, Button, Check, Choice, Dialog, Empty, Field, Input, Load, PageHead, Tabs, Tag, btn, useToast } from '@/lib/ui';
import { HOME } from '@/lib/site';

interface Store { slug: string | null; enabled: boolean; headline: string | null; delivers: boolean; deliveryPaise: number; minOrderPaise: number; showRatings: boolean; itemCount: number }
const STATE: Record<StoreOrder['status'], [string, boolean]> = { NEW: ['New', true], ACCEPTED: ['Accepted', true], READY: ['Ready', true], DONE: ['Done', false], REJECTED: ['Rejected', false] };
export default function Online() {
  const { can } = useShop();
  const toast = useToast();
  const [tab, setTab] = useState<'orders' | 'shop'>(useSearchParams().get('tab') === 'shop' ? 'shop' : 'orders');
  const store = useGet<Store>('/store');
  const orders = useGet<StoreOrder[]>('/orders');
  const s = store.data;
  const url = s?.slug ? `${typeof location === 'undefined' ? '' : location.origin}${HOME}/store?s=${s.slug}` : '';
  return <div className="max-w-4xl"><PageHead title="Online shop" note={!s ? '\u00a0' : s.enabled ? 'Open. Buyers order from your link and pay you directly.' : 'Closed. Nobody can order yet.'}>{s?.enabled && <><a href={url} target="_blank" rel="noreferrer" className={btn('plain')}>See your shop</a><Button onClick={() => navigator.clipboard.writeText(url).then(() => toast('Link copied'), () => toast(url))}>Copy link</Button></>}</PageHead>
    <Tabs label="Show" value={tab} onChange={setTab} options={[['orders', 'Orders'], ['shop', 'Shop settings']]} />
    <div className="pt-5">{tab === 'shop' ? <Load q={store}>{s && (can('shop') ? <StoreForm key={JSON.stringify(s)} s={s} /> : <p className="text-muted">Ask the owner or a manager to change these settings.</p>)}</Load>
      : <Load q={orders}>{orders.data?.length ? <ul className="space-y-4">{orders.data.map((o) => <Order key={o.id} o={o} />)}</ul> : <Empty title="No orders yet" action={!s?.enabled && can('shop') && <Button onClick={() => setTab('shop')}>Open your shop</Button>}>{s?.enabled ? 'Send your link to customers on WhatsApp, or put its QR at the counter.' : 'Choose which items to show, pick an address, and share the link.'}</Empty>}</Load>}</div></div>;
}
function Order({ o }: { o: StoreOrder }) {
  const [bill, setBill] = useState(false);
  const move = useSave<string>((status, call) => call('PATCH', `/orders/${o.id}`, { status }), { say: 'Order updated' });
  const [word, waits] = STATE[o.status];
  const live = o.status !== 'DONE' && o.status !== 'REJECTED';
  return <li className="rounded-xl border border-line p-4 sm:p-5"><div className="flex flex-wrap items-start justify-between gap-3"><div><p translate="no" className="flex items-center gap-2 text-lg font-semibold">{o.name}<Tag waits={waits}>{word}</Tag></p><p className="text-[15px] text-muted">{o.number}, {when(o.createdAt)}, <a href={`tel:${o.mobile}`} className="underline">{o.mobile}</a></p></div><b className="figure text-3xl">{rupees(o.totalPaise)}</b></div>
    <ul className="my-3 border-y border-line py-2 tabular-nums">{o.lines.map((l) => <li key={l.name} className="flex justify-between gap-4 py-0.5"><span translate="no">{l.name}, {qty(l.qtyMilli)} {l.unit}</span><span>{rupees(l.totalPaise)}</span></li>)}{o.couponCode && <li className="flex justify-between py-0.5"><span>Coupon {o.couponCode}</span><span>{rupees(o.totalPaise - o.deliveryPaise - o.lines.reduce((s, l) => s + l.totalPaise, 0))}</span></li>}{o.deliveryPaise > 0 && <li className="flex justify-between py-0.5"><span>Delivery</span><span>{rupees(o.deliveryPaise)}</span></li>}</ul>
    <p>{o.address ? <>Deliver to {o.address}</> : 'They will collect it from the shop'}</p>{o.note && <p className="mt-1">“{o.note}”</p>}
    <div className="mt-4 flex flex-wrap gap-2">{o.status === 'NEW' && <Button small busy={move.isPending} onClick={() => move.mutate('ACCEPTED')}>Accept</Button>}{o.status === 'ACCEPTED' && <Button small busy={move.isPending} onClick={() => move.mutate('READY')}>{o.address ? 'Sent for delivery' : 'Ready to collect'}</Button>}{o.status === 'READY' && <Button small busy={move.isPending} onClick={() => move.mutate('DONE')}>{o.address ? 'Delivered' : 'Collected'}</Button>}
      {o.billId ? <Link href={`/app/bills/view?id=${o.billId}`} className={btn('plain', true)}>Bill {o.billNumber}</Link> : o.status !== 'REJECTED' && <Button small tone="plain" onClick={() => setBill(true)}>Make bill</Button>}{live && !o.billId && <Button small tone="danger" disabled={move.isPending} onClick={() => move.mutate('REJECTED')}>Reject</Button>}</div>
    {bill && <Dialog title={`Bill for ${o.name}`} onClose={() => setBill(false)}><BillForm o={o} done={() => setBill(false)} /></Dialog>}</li>;
}
function BillForm({ o, done }: { o: StoreOrder; done: () => void }) {
  const [pay, setPay] = useState<'none' | 'CASH' | 'ONLINE'>('none');
  const save = useSave<void>((_, call) => call('POST', `/orders/${o.id}/bill`, pay === 'none' ? { paid: false } : { paid: true, mode: pay }), { say: 'Bill made', then: done });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}><p>Makes a sale bill of {rupees(o.totalPaise)}, takes the goods out of stock and adds it to {o.name}’s khata.</p><Choice label="Payment" value={pay} onChange={setPay} options={[['none', 'Not paid'], ['CASH', 'Cash'], ['ONLINE', 'Online']]} />{pay === 'ONLINE' && <p className="text-[15px] text-muted">Check that the money is in your bank first. This app is not told when a UPI payment arrives.</p>}<Button type="submit" className="w-full" busy={save.isPending}>Make bill</Button></form>;
}
function StoreForm({ s }: { s: Store }) {
  const { shop } = useShop();
  const [slug, setSlug] = useState(s.slug ?? shop.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)); const [enabled, setEnabled] = useState(s.enabled); const [headline, setHeadline] = useState(s.headline ?? ''); const [delivers, setDelivers] = useState(s.delivers); const [showRatings, setRatings] = useState(s.showRatings); const [fee, setFee] = useState(fromPaise(s.deliveryPaise)); const [least, setLeast] = useState(fromPaise(s.minOrderPaise));
  const bad = toPaise(fee || '0') === null || toPaise(least || '0') === null;
  const save = useSave<void>((_, call) => call('PUT', '/store', { slug, enabled, headline, delivers, showRatings, deliveryPaise: toPaise(fee || '0'), minOrderPaise: toPaise(least || '0') }), { say: 'Shop settings saved' });
  return <form className="max-w-lg space-y-5" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!bad) save.mutate(); }}>
    <Check label="Shop is open" hint="Turn this off on holidays. Orders you already have stay." checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
    <p className="rounded-lg bg-paper px-4 py-3 text-[15px]">{s.itemCount ? `${s.itemCount} ${s.itemCount === 1 ? 'item is' : 'items are'} on show.` : 'No items are on show yet.'} Tick “Show in my online shop” on an item to add it. <Link href="/app/items" className="font-medium text-petrol underline">Open items</Link></p>
    <Field label="Address of your shop" hint={`Buyers open ${typeof location === 'undefined' ? '' : location.host}${HOME}/store?s=${slug || 'your-shop'}`}><Input required minLength={3} maxLength={40} pattern="[a-z0-9][a-z0-9\-]*[a-z0-9]" title="Small letters, digits and hyphens" value={slug} onChange={(e) => setSlug(e.target.value.toLowerCase())} /></Field>
    <Field label="Line under your shop’s name"><Input maxLength={160} placeholder="Fresh groceries, open 7 am to 10 pm" value={headline} onChange={(e) => setHeadline(e.target.value)} /></Field>
    <Check label="We deliver" hint="Off means buyers collect from the shop" checked={delivers} onChange={(e) => setDelivers(e.target.checked)} />
    <Check label="Show ratings to buyers" hint="Your average, and what people wrote with their first name. Words you hid stay hidden." checked={showRatings} onChange={(e) => setRatings(e.target.checked)} />
    <div className="grid grid-cols-2 gap-4">{delivers && <Field label="Delivery charge"><AmountInput value={fee} onChange={(e) => setFee(e.target.value)} /></Field>}<Field label="Smallest order"><AmountInput value={least} onChange={(e) => setLeast(e.target.value)} /></Field></div>
    {delivers && toPaise(fee || '0') !== 0 && <p className="text-sm text-muted">The delivery charge is added to the bill without GST. If you are GST registered, ask your accountant whether it needs GST.</p>}
    <Button type="submit" disabled={bad} busy={save.isPending}>Save shop settings</Button></form>;
}
