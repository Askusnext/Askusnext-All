'use client';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, Suspense, useEffect, useState } from 'react';
import { ApiError, api, publicUrl } from '@/lib/api';
import { APP_NAME, niceDay, qty, rupees } from '@/lib/format';
import { Icon } from '@/lib/icon';
import { Stars } from '@/lib/stars';
import type { Rating } from '@/lib/types';
import { Button, Choice, Dialog, Empty, Field, Input, Load, SearchInput, cx, useToast } from '@/lib/ui';

interface Goods { id: string; name: string; unit: string; category: string | null; description: string | null; photo: string | null; pricePaise: number; left: number | null; group: { id: string; name: string; options: { name: string; value: string }[] } | null }
interface Shop { name: string; headline: string | null; phone: string | null; address: string | null; logo: string | null; delivers: boolean; deliveryPaise: number; minOrderPaise: number; coupons: boolean; ratings: { count: number; average: number; rows: (Rating & { name: string; ratedOn: string })[] } | null; items: Goods[] }
/** Sizes and colours of one thing share a row. The buyer picks which one there. */
const fold = (items: Goods[]) => [...items.reduce((m, i) => { const k = i.group?.id ?? i.id; m.set(k, [...(m.get(k) ?? []), i]); return m; }, new Map<string, Goods[]>())];
const stepOf = (i: Goods) => (['kg', 'l', 'm'].includes(i.unit) ? 500 : 1000);
/** The shop as a buyer sees it. No login. */
function Store() {
  const slug = useSearchParams().get('s') ?? '';
  const q = useQuery<Shop, ApiError>({ queryKey: ['store', slug], queryFn: () => api('GET', `/public/store/${encodeURIComponent(slug || '-')}`), retry: false });
  const [basket, setBasket] = useState<Record<string, number>>({});
  const [search, setSearch] = useState('');
  const [paying, setPaying] = useState(false);
  const key = `khata_basket_${slug}`;
  useEffect(() => { try { setBasket(JSON.parse(localStorage.getItem(key) ?? '{}')); } catch { /* start with an empty basket */ } }, [key]);
  const put = (id: string, n: number) => { const next = { ...basket, [id]: n }; if (n <= 0) delete next[id]; setBasket(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* kept until the page closes */ } };
  const d = q.data;
  const t = search.trim().toLowerCase();
  const items = d?.items.filter((i) => !t || i.name.toLowerCase().includes(t) || i.category?.toLowerCase().includes(t)) ?? [];
  const groups = [...new Set(items.map((i) => i.category ?? ''))];
  const lines = (d?.items ?? []).filter((i) => basket[i.id]).map((i) => ({ i, n: i.left === null ? basket[i.id] : Math.min(basket[i.id], i.left) })).filter((l) => l.n > 0);
  const total = lines.reduce((s, { i, n }) => s + Math.round((i.pricePaise * n) / 1000), 0);
  const photo = (id: string) => publicUrl(`/public/store/${encodeURIComponent(slug)}/photo/${id}`);
  return <div className="min-h-dvh bg-paper"><main className="mx-auto min-h-dvh max-w-3xl bg-white pb-32 sm:shadow-page"><Load q={q}>{d && <>
    <header className="flex items-center gap-4 bg-petrol px-5 py-7 text-white sm:px-8">{d.logo && /* eslint-disable-next-line @next/next/no-img-element */ <img src={photo(d.logo)} alt="" className="size-16 rounded-xl bg-white object-contain p-1" />}<div className="min-w-0"><h1 translate="no" className="text-[28px] leading-tight font-semibold">{d.name}</h1>{d.headline && <p className="mt-0.5">{d.headline}</p>}<p className="mt-1 text-[15px] text-white/80">{[d.address, d.delivers ? (d.deliveryPaise ? `Delivery ${rupees(d.deliveryPaise)}` : 'Free delivery') : 'Collect from the shop'].filter(Boolean).join('. ')}</p>{d.ratings && <a href="#ratings" className="mt-1.5 inline-block text-[15px] font-medium underline underline-offset-3">{d.ratings.average} of 5 stars, {d.ratings.count} {d.ratings.count === 1 ? 'rating' : 'ratings'}</a>}</div>{d.phone && <a href={`tel:${d.phone}`} className="ml-auto shrink-0 rounded-lg border border-white/40 px-4 py-2 font-semibold hover:bg-white/10">Call</a>}</header>
    <div className="px-5 pt-5 sm:px-8">{d.items.length > 8 && <SearchInput aria-label="Search items" placeholder="Search this shop" value={search} onChange={(e) => setSearch(e.target.value)} />}
      {groups.map((g) => <section key={g} className="mt-6">{g && <h2 className="mb-1 text-lg font-semibold">{g}</h2>}<ul className="border-b border-line">{fold(items.filter((i) => (i.category ?? '') === g)).map(([k, kinds]) => <GoodsRow key={k} kinds={kinds} basket={basket} put={put} photo={photo} />)}</ul></section>)}
      {!items.length && <Empty title={t ? 'Nothing matches' : 'Nothing is on show yet'}>{t ? 'Try another word.' : 'Call the shop to ask what they have.'}</Empty>}
      {d.ratings && <section id="ratings" className="mt-10"><h2 className="text-lg font-semibold">What customers say</h2><p className="mt-1 flex items-center gap-2"><Stars n={d.ratings.average} className="size-5" /><b className="font-semibold">{d.ratings.average}</b><span className="text-muted">from {d.ratings.count} {d.ratings.count === 1 ? 'rating' : 'ratings'}</span></p>{d.ratings.rows.length > 0 && <ul className="mt-3 border-b border-line">{d.ratings.rows.map((r, i) => <li key={i} className="border-t border-line py-3"><p className="flex flex-wrap items-center gap-x-2.5"><span translate="no" className="font-medium">{r.name}</span><Stars n={r.stars} /><span className="text-sm text-muted">{niceDay(r.ratedOn)}</span></p><p className="mt-1 break-words">{r.text}</p>{r.reply && <p className="mt-2 border-l-2 border-body pl-3 break-words"><span translate="no" className="block text-sm text-muted">{d.name} answered</span>{r.reply}</p>}</li>)}</ul>}</section>}
      <p className="mt-8 text-sm text-muted">Prices include GST. Made with {APP_NAME}.</p></div>
    {lines.length > 0 && <div className="fixed inset-x-0 bottom-0 z-10 pb-[env(safe-area-inset-bottom)]"><button type="button" onClick={() => setPaying(true)} className="mx-auto mb-3 flex w-[calc(100%-1.5rem)] max-w-[44rem] cursor-pointer items-center justify-between rounded-xl bg-petrol px-5 py-4 text-white shadow-pop hover:bg-petrol-deep"><span>{lines.length} {lines.length === 1 ? 'item' : 'items'}, <b className="money text-lg">{rupees(total)}</b></span><span className="flex items-center gap-1 font-semibold">See basket<Icon name="right" /></span></button></div>}
    {paying && <Dialog title="Your basket" onClose={() => setPaying(false)}><Checkout slug={slug} shop={d} lines={lines} total={total} clear={() => { try { localStorage.removeItem(key); } catch { /* nothing kept */ } }} /></Dialog>}
  </>}</Load></main></div>;
}
/** One row of the shop. With sizes or colours, choosing one shows its own price and what is left of it. */
function GoodsRow({ kinds, basket, put, photo }: { kinds: Goods[]; basket: Record<string, number>; put: (id: string, n: number) => void; photo: (id: string) => string }) {
  const isOut = (k: Goods) => k.left !== null && k.left < stepOf(k);
  const [at, setAt] = useState(() => (kinds.find((k) => basket[k.id]) ?? kinds.find((k) => !isOut(k)) ?? kinds[0]).id);
  const i = kinds.find((k) => k.id === at) ?? kinds[0];
  const names = i.group?.options.map((o) => o.name) ?? [];
  // Changing one choice keeps the others where that kind exists, and otherwise moves to the nearest one that does.
  const choose = (n: number, value: string) => { const want = i.group!.options.map((o, x) => (x === n ? value : o.value)); const same = (k: Goods) => k.group!.options.filter((o, x) => o.value === want[x]).length; const best = kinds.filter((k) => k.group!.options[n].value === value).sort((a, b) => same(b) - same(a))[0]; if (best) setAt(best.id); };
  const n = Math.min(basket[i.id] ?? 0, i.left ?? Infinity), step = stepOf(i), out = isOut(i);
  return <li className="border-t border-line py-4"><div className="flex items-center gap-4">{i.photo && /* eslint-disable-next-line @next/next/no-img-element */ <img src={photo(i.photo)} alt="" loading="lazy" className="size-20 shrink-0 rounded-lg bg-paper object-cover" />}<div className="min-w-0 flex-1"><p className="font-medium">{i.group?.name ?? i.name}</p>{i.description && <p className="line-clamp-2 text-sm text-muted">{i.description}</p>}<p className="mt-0.5"><b className="money text-[17px]">{rupees(i.pricePaise)}</b> <span className="text-sm text-muted">{i.unit === 'pcs' ? 'each' : `per ${i.unit}`}{!out && i.left !== null && i.left <= 5000 && `, only ${qty(i.left)} left`}</span></p></div>
          {out ? <span className="shrink-0 text-muted">Sold out</span> : n ? <div className="flex shrink-0 items-center rounded-lg border border-petrol"><button type="button" aria-label={`Less ${i.name}`} onClick={() => put(i.id, n - step)} className="grid size-11 cursor-pointer place-items-center text-2xl text-petrol">−</button><span aria-live="polite" className="min-w-10 text-center font-semibold tabular-nums">{qty(n)}</span><button type="button" aria-label={`More ${i.name}`} disabled={i.left !== null && n + step > i.left} onClick={() => put(i.id, n + step)} className="grid size-11 cursor-pointer place-items-center text-petrol disabled:opacity-30"><Icon name="plus" /></button></div>
            : <Button tone="plain" className="shrink-0 !text-petrol" aria-label={`Add ${i.name}`} onClick={() => put(i.id, Math.min(1000, i.left ?? 1000))}>Add</Button>}</div>
    {names.map((name, x) => <div key={name} role="radiogroup" aria-label={name} className="mt-3 flex flex-wrap items-center gap-2"><span className="mr-1 text-[15px] text-muted">{name}</span>{[...new Set(kinds.map((k) => k.group!.options[x].value))].map((v) => <button key={v} type="button" role="radio" aria-checked={v === i.group!.options[x].value} onClick={() => choose(x, v)} className={cx('h-10 min-w-11 cursor-pointer rounded-lg border px-3 font-medium', v === i.group!.options[x].value ? 'border-petrol bg-petrol-soft text-petrol' : 'border-line bg-white hover:border-muted/60')}>{v}</button>)}</div>)}</li>;
}
function Checkout({ slug, shop, lines, total, clear }: { slug: string; shop: Shop; lines: { i: Goods; n: number }[]; total: number; clear: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [clientId] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(''); const [mobile, setMobile] = useState(''); const [how, setHow] = useState<'collect' | 'deliver'>(shop.delivers ? 'deliver' : 'collect'); const [address, setAddress] = useState(''); const [note, setNote] = useState(''); const [code, setCode] = useState(''); const [off, setOff] = useState<{ code: string; offPaise: number } | null>(null);
  const goods = lines.map((l) => ({ itemId: l.i.id, qtyMilli: l.n }));
  const apply = useMutation<{ code: string; offPaise: number }, ApiError>({ mutationFn: () => api('POST', `/public/store/${encodeURIComponent(slug)}/coupon`, { code, mobile, lines: goods }), onSuccess: setOff, onError: (e) => toast(e.message, true) });
  const fee = how === 'deliver' ? shop.deliveryPaise : 0;
  const all = Math.round((total - (off?.offPaise ?? 0) + fee) / 100) * 100, small = total < shop.minOrderPaise;
  const send = useMutation<{ trackToken: string }, ApiError>({ mutationFn: () => api('POST', `/public/store/${encodeURIComponent(slug)}/orders`, { clientId, name, mobile, address: how === 'deliver' ? address : undefined, note, couponCode: off?.code, lines: goods }), onSuccess: (r) => { clear(); router.push(`/order?t=${r.trackToken}`); }, onError: (e) => toast(e.message, true) });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!small) send.mutate(); }}><ul className="border-y border-line py-2 tabular-nums">{lines.map(({ i, n }) => <li key={i.id} className="flex justify-between gap-4 py-1"><span translate="no">{i.name}, {qty(n)} {i.unit}</span><span>{rupees(Math.round((i.pricePaise * n) / 1000))}</span></li>)}{off && <li className="flex justify-between py-1"><span>Coupon {off.code}</span><span>−{rupees(off.offPaise)}</span></li>}{fee > 0 && <li className="flex justify-between py-1"><span>Delivery</span><span>{rupees(fee)}</span></li>}</ul>
    <p className="flex items-baseline justify-between"><span className="font-semibold">Total</span><span className="figure text-3xl">{rupees(all)}</span></p>{small && <p className={cx('rounded-lg bg-marigold-soft px-3 py-2')}>The smallest order here is {rupees(shop.minOrderPaise)}. Add {rupees(shop.minOrderPaise - total)} more.</p>}
    {shop.delivers && <Choice label="How do you want it?" value={how} onChange={setHow} options={[['deliver', 'Deliver to me'], ['collect', 'I will collect']]} />}
    <Field label="Your name"><Input required maxLength={120} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></Field><Field label="Mobile number" hint={`${shop.name} calls you on this if something is unclear`}><Input required type="tel" autoComplete="tel" value={mobile} onChange={(e) => { setMobile(e.target.value); setOff(null); }} /></Field>
    {shop.coupons && (off ? <p className="flex items-center justify-between rounded-lg bg-paper px-4 py-2.5"><span>{off.code} takes off {rupees(off.offPaise)}</span><button type="button" onClick={() => { setOff(null); setCode(''); }} className="cursor-pointer font-medium text-petrol underline">Remove</button></p>
      : <div className="flex items-end gap-2"><div className="min-w-0 flex-1"><Field label="Coupon" hint={mobile ? undefined : 'Write your mobile number first'}><Input maxLength={20} className="uppercase" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (code.trim() && mobile) apply.mutate(); } }} /></Field></div><Button tone="plain" className={cx(!mobile && 'mb-6')} disabled={!code.trim() || !mobile || apply.isPending} onClick={() => apply.mutate()}>Apply</Button></div>)}
    {how === 'deliver' && <Field label="Address"><Input required maxLength={400} autoComplete="street-address" value={address} onChange={(e) => setAddress(e.target.value)} /></Field>}<Field label="Note for the shop"><Input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    <Button type="submit" className="w-full" disabled={small || !lines.length || send.isPending}>{send.isPending ? 'Sending…' : 'Place order'}</Button><p className="text-sm text-muted">You pay {shop.name} directly, after they accept the order.</p></form>;
}
export default function Page() { return <Suspense><Store /></Suspense>; }
