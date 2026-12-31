'use client';
import Link from 'next/link';
import { type FormEvent, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { type ApiError, api } from '@/lib/api';
import { AskApproval } from '@/lib/approval';
import { couponShares, fromPaise, qty, rupees, taxLine, toMilli, toPaise, today } from '@/lib/format';
import { Icon } from '@/lib/icon';
import { PartyPick, ScanButton } from '@/lib/pick';
import { PrintDialog } from '@/lib/print';
import { useGet, useSave, useShop } from '@/lib/shop';
import { useTell } from '@/lib/tell';
import type { Bill, Item, Party, PriceList } from '@/lib/types';
import { UpiQr } from '@/lib/upi';
import { AmountInput, Button, Dialog, Empty, Field, Input, Load, SearchInput, btn, cx, useToast } from '@/lib/ui';

/** `price` is what someone typed. Without it the customer's own price or the item's price is used. */
interface Line { key: number; itemId: string | null; name: string; unit: string; hsn: string | null; gstBps: number; taxInclusive: boolean; base: number; stockMilli: number | null; qty: string; price: string | null }
interface Cart { id: string; lines: Line[]; party: Party | null; less: string }
interface Held extends Cart { at: number }
const fresh = (): Cart => ({ id: crypto.randomUUID(), lines: [], party: null, less: '' });
const read = <T,>(key: string, none: T): T => { try { return JSON.parse(localStorage.getItem(key) ?? '') as T; } catch { return none; } };

/** Made for a queue: scan or tap, take the money, next customer. */
export default function Counter() {
  const { shop, base } = useShop();
  const toast = useToast();
  const mine = `khata_counter_${shop.id}`;
  // Kept on this device, so a page that is opened again still has the half-made bill.
  const [cart, setCart] = useState<Cart>(() => read(mine, fresh()));
  const [held, setHeld] = useState<Held[]>(() => read(`${mine}_held`, []));
  useEffect(() => localStorage.setItem(mine, JSON.stringify(cart)), [mine, cart]);
  useEffect(() => localStorage.setItem(`${mine}_held`, JSON.stringify(held)), [mine, held]);
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());
  const [open, setOpen] = useState<'cash' | 'online' | 'later' | 'who' | 'amount' | 'cart' | null>(null);
  const [asking, setAsking] = useState<{ reason: string; bill: object } | null>(null);
  const [done, setDone] = useState<{ bill: Bill; back: number } | null>(null);
  const box = useRef<HTMLInputElement>(null);
  const items = useGet<Item[]>(`/items?${new URLSearchParams({ sort: 'sold', limit: '60', q: term })}`);
  const list = useGet<PriceList>(cart.party?.priceListId ? `/price-lists/${cart.party.priceListId}` : null);
  const prices = useMemo(() => (cart.party?.priceListId && list.data?.id === cart.party.priceListId ? new Map(list.data.items!.map((i) => [i.itemId, i.pricePaise])) : null), [cart.party, list.data]);

  const change = (key: number, p: Partial<Line>) => setCart((c) => ({ ...c, lines: c.lines.map((l) => (l.key === key ? { ...l, ...p } : l)) }));
  const remove = (key: number) => setCart((c) => ({ ...c, lines: c.lines.filter((l) => l.key !== key) }));
  const step = (l: Line, by: number) => { const n = (toMilli(l.qty) ?? 0) + by * 1000; if (n <= 0) remove(l.key); else change(l.key, { qty: String(n / 1000) }); };
  const add = useCallback((i: Item) => setCart((c) => {
    const old = c.lines.find((l) => l.itemId === i.id);
    if (old) return { ...c, lines: c.lines.map((l) => (l === old ? { ...l, qty: String(((toMilli(l.qty) ?? 0) + 1000) / 1000) } : l)) };
    const key = Math.max(0, ...c.lines.map((l) => l.key)) + 1;
    return { ...c, lines: [...c.lines, { key, itemId: i.id, name: i.name, unit: i.unit, hsn: i.hsn, gstBps: i.gstBps, taxInclusive: i.taxInclusive, base: i.salePricePaise, stockMilli: i.kind === 'PRODUCT' ? i.stockMilli : null, qty: '1', price: null }] };
  }), []);
  const scan = async (code: string) => {
    const [i] = await api<Item[]>('GET', `${base}/items?${new URLSearchParams({ q: code, limit: '1' })}`).catch(() => []);
    if (i && i.barcode === code) { add(i); setSearch(''); return true; }
    return false;
  };
  // A scanner types the code and presses Enter. Typing a name and pressing Enter takes the first match.
  const enter = async () => {
    const code = search.trim();
    if (!code) return;
    if (await scan(code)) return;
    const first = items.data?.[0];
    if (first && term === code && !items.isFetching) { add(first); setSearch(''); } else toast(`Nothing found for ${code}`, true);
  };

  const sums = useMemo(() => {
    const interstate = !!(cart.party?.stateCode && shop.stateCode && cart.party.stateCode !== shop.stateCode);
    let ok = cart.lines.length > 0;
    const good = cart.lines.map((l) => {
      const qtyMilli = toMilli(l.qty) ?? 0, typed = l.price === null ? null : toPaise(l.price || '0'), pricePaise = l.price === null ? (l.itemId && prices?.get(l.itemId)) || l.base : typed ?? 0;
      if (!qtyMilli || (l.price !== null && typed === null) || (!shop.allowNegativeStock && l.stockMilli !== null && qtyMilli > l.stockMilli)) ok = false;
      const row = { qtyMilli, pricePaise, discountPaise: 0, gstBps: l.gstBps, taxInclusive: l.taxInclusive };
      return { ...row, key: l.key, netPaise: Math.round((qtyMilli * pricePaise) / 1000), totalPaise: taxLine(row, interstate).totalPaise };
    });
    const before = good.reduce((s, l) => s + l.totalPaise, 0), less = cart.less ? toPaise(cart.less) : 0;
    if (less === null || less > before) ok = false;
    const shares = less && less <= before ? couponShares(good, less) : [];
    const lines = good.map((l, i) => ({ ...l, discountPaise: shares[i] ?? 0 }));
    const exact = lines.reduce((s, l) => s + taxLine(l, interstate).totalPaise, 0);
    return { ok, lines, before, less: less ?? 0, total: Math.round(exact / 100) * 100 };
  }, [cart, prices, shop.stateCode, shop.allowNegativeStock]);
  const count = cart.lines.length;

  const next = useCallback(() => { setDone(null); setSearch(''); setTimeout(() => box.current?.focus(), 50); }, []);
  const hold = () => { setHeld((h) => [...h, { ...cart, at: Date.now() }]); setCart(fresh()); next(); };
  const resume = (h: Held) => { setHeld((all) => [...all.filter((x) => x.id !== h.id), ...(count ? [{ ...cart, at: Date.now() }] : [])]); const { at: _at, ...c } = h; setCart(c); };
  const sent = useRef<object>({});
  const save = useSave<{ paid: boolean; mode?: 'CASH' | 'ONLINE'; got?: number }, Bill>((v, call) => call('POST', '/bills', (sent.current = {
    clientId: cart.id, type: 'SALE', billDate: today(), ...(cart.party ? { partyId: cart.party.id } : {}), paidPaise: v.paid ? sums.total : 0, mode: v.paid ? v.mode : undefined,
    lines: cart.lines.map((l, i) => ({ itemId: l.itemId, name: l.name, hsn: l.hsn, unit: l.unit, gstBps: l.gstBps, taxInclusive: l.taxInclusive, qtyMilli: sums.lines[i].qtyMilli, pricePaise: sums.lines[i].pricePaise, discountPaise: sums.lines[i].discountPaise })),
  })), { refused: (e: ApiError) => e.code === 'APPROVAL' && (setOpen(null), setAsking({ reason: e.message, bill: sent.current }), true) });
  const pay = (paid: boolean, mode?: 'CASH' | 'ONLINE', got = sums.total) => save.mutate({ paid, mode, got }, { onSuccess: (b) => { setOpen(null); setCart(fresh()); setDone({ bill: b, back: Math.max(got - b.totalPaise, 0) }); } });

  const ready = sums.ok && !open && !done && !asking;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'F8' && e.key !== 'F9') return;
      e.preventDefault();
      if (ready) setOpen(e.key === 'F8' ? 'cash' : 'online');
    };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [ready]);

  const bill = <div className="flex min-h-0 flex-col">
    <div className="mb-3 flex items-center justify-between gap-3"><button type="button" onClick={() => setOpen('who')} className="flex min-w-0 cursor-pointer items-center gap-2 font-medium text-petrol"><Icon name="staff" /><span translate={cart.party ? 'no' : undefined} className="truncate">{cart.party?.name ?? 'Add customer'}</span></button>
      {count > 0 && <Button small tone="quiet" onClick={hold}>Hold</Button>}</div>
    {count ? <ul className="border-b border-line">{cart.lines.map((l, i) => { const s = sums.lines[i], short = l.stockMilli !== null && s.qtyMilli > l.stockMilli; return <li key={l.key} className="border-t border-line py-2.5">
      <div className="flex items-start justify-between gap-3"><p translate="no" className="min-w-0 font-medium break-words">{l.name}</p><b className="money shrink-0">{rupees(s.totalPaise)}</b></div>
      <div className="mt-1.5 flex items-center gap-2"><div className="flex items-center rounded-lg border border-line bg-white"><button type="button" aria-label="One less" onClick={() => step(l, -1)} className="grid size-9 cursor-pointer place-items-center text-xl font-semibold text-petrol">−</button>
          <input aria-label="Quantity" inputMode="decimal" value={l.qty} onChange={(e) => change(l.key, { qty: e.target.value })} aria-invalid={!toMilli(l.qty)} className="w-12 bg-transparent text-center font-semibold tabular-nums outline-none aria-invalid:text-gave" /><button type="button" aria-label="One more" onClick={() => step(l, 1)} className="grid size-9 cursor-pointer place-items-center text-xl font-semibold text-petrol">+</button></div>
        <span className="text-sm text-muted">{l.unit} ×</span><span className="w-24"><AmountInput aria-label="Price" className="!h-9" value={l.price ?? fromPaise(s.pricePaise)} onChange={(e) => change(l.key, { price: e.target.value })} aria-invalid={l.price !== null && toPaise(l.price || '0') === null} /></span>
        <button type="button" aria-label="Remove" onClick={() => remove(l.key)} className="ml-auto grid size-9 cursor-pointer place-items-center rounded-lg text-muted hover:bg-white hover:text-gave"><Icon name="close" /></button></div>
      {short && <p className="mt-1 text-sm font-medium"><span className="rounded-md bg-marigold-soft px-1.5 py-0.5">Only {qty(Math.max(l.stockMilli!, 0))} {l.unit} in stock{!shop.allowNegativeStock && ', so this cannot be saved'}</span></p>}</li>; })}</ul>
      : <p className="rounded-lg border border-dashed border-line px-4 py-8 text-center text-muted">Scan or tap an item to start.</p>}
    <button type="button" onClick={() => setOpen('amount')} className="mt-2 cursor-pointer self-start py-1 font-medium text-petrol">Add an amount without an item</button>
    {count > 0 && <><div className="mt-3 flex items-center justify-between gap-3"><span className="text-muted">Less</span><span className="w-32"><AmountInput aria-label="Take off the bill" className="!h-9 text-right" value={cart.less} onChange={(e) => setCart((c) => ({ ...c, less: e.target.value }))} aria-invalid={cart.less !== '' && (toPaise(cart.less) === null || sums.less > sums.before)} /></span></div>
      <div className="mt-3 flex items-baseline justify-between border-t-2 border-body pt-3"><span className="font-semibold">Total</span><span className="figure text-4xl" aria-live="polite">{rupees(sums.total)}</span></div>
      <div className="mt-4 grid grid-cols-2 gap-2"><Button disabled={!sums.ok} onClick={() => setOpen('cash')}>Cash<kbd className="hidden font-sans text-sm font-normal opacity-75 md:inline">F8</kbd></Button><Button disabled={!sums.ok} onClick={() => setOpen('online')}>UPI<kbd className="hidden font-sans text-sm font-normal opacity-75 md:inline">F9</kbd></Button><Button tone="plain" className="col-span-2" disabled={!sums.ok} onClick={() => setOpen(cart.party ? 'later' : 'who')}>Write in their khata</Button></div></>}
  </div>;

  return <div className="grid grid-cols-1 gap-6 pb-20 lg:grid-cols-[minmax(0,1fr)_360px] lg:pb-0">
    <div className="min-w-0"><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h1 className="text-[26px] leading-tight font-semibold">Counter</h1>{held.length > 0 && <div className="flex flex-wrap items-center gap-2"><span className="text-muted">On hold</span>{held.map((h) => <Button key={h.id} small tone="plain" onClick={() => resume(h)}><span translate={h.party ? 'no' : undefined}>{h.party?.name ?? new Date(h.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}</span></Button>)}</div>}</div>
      <div className="flex gap-2"><span className="min-w-0 flex-1" onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void enter(); } }}><SearchInput ref={box} autoFocus aria-label="Scan or search" placeholder="Scan, or type a name" value={search} onChange={(e) => setSearch(e.target.value)} /></span><ScanButton keep onCode={(c) => void scan(c).then((ok) => { if (!ok) toast(`No item has the barcode ${c}`, true); })} /></div>
      <div className="mt-4"><Load q={items}>{items.data?.length ? <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">{items.data.map((i) => { const n = cart.lines.find((l) => l.itemId === i.id); return <li key={i.id}><button type="button" onClick={() => { add(i); if (search) { setSearch(''); box.current?.focus(); } }} className={cx('flex h-24 w-full cursor-pointer flex-col justify-between rounded-xl border p-3 text-left transition-colors active:translate-y-px', n ? 'border-petrol bg-petrol-soft' : 'border-line hover:border-muted/50')}><span translate="no" className="line-clamp-2 leading-tight font-medium">{i.name}</span><span className="flex items-baseline justify-between gap-2"><span className="money">{rupees(prices?.get(i.id) ?? i.salePricePaise)}</span>{n ? <b className="text-sm text-petrol tabular-nums">× {n.qty}</b> : i.kind === 'PRODUCT' && i.stockMilli <= 0 && <span className="text-sm text-muted">Out</span>}</span></button></li>; })}</ul>
        : term ? <Empty title="No items match">Try another name or code, or add an amount without an item.</Empty> : <Empty title="No items yet" action={<Link href="/app/items" className={btn('ink')}>Add items</Link>}>Add what you sell once. What sells most shows here first.</Empty>}</Load></div></div>
    <aside aria-label="This bill" className="hidden h-fit rounded-xl bg-paper p-5 lg:sticky lg:top-5 lg:block">{bill}</aside>
    {count > 0 && <button type="button" onClick={() => setOpen('cart')} className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 flex h-14 cursor-pointer items-center justify-between rounded-xl bg-petrol px-5 text-white shadow-pop md:left-[calc(224px+1rem)] md:bottom-4 lg:hidden"><span className="font-medium">{count} {count === 1 ? 'item' : 'items'}</span><span className="flex items-center gap-2"><span className="figure text-2xl">{rupees(sums.total)}</span><Icon name="right" /></span></button>}
    {open === 'cart' && <Dialog title="This bill" onClose={() => setOpen(null)}>{bill}</Dialog>}
    {open === 'who' && <Dialog title="Who is buying?" onClose={() => setOpen(null)}><div className="space-y-4"><PartyPick label="Customer" party={cart.party} onPick={(p) => { setCart((c) => ({ ...c, party: p })); if (p) setOpen(null); }} /><p className="text-muted">Leave it empty for a customer who pays now. Choose one to use their prices or to write the bill in their khata.</p>{cart.party && <Button tone="plain" onClick={() => { setCart((c) => ({ ...c, party: null })); setOpen(null); }}>No customer</Button>}</div></Dialog>}
    {open === 'amount' && <Dialog title="Add an amount" onClose={() => setOpen(null)}><Loose add={(name, paise) => { setCart((c) => ({ ...c, lines: [...c.lines, { key: Math.max(0, ...c.lines.map((l) => l.key)) + 1, itemId: null, name, unit: 'pcs', hsn: null, gstBps: 0, taxInclusive: false, base: paise, stockMilli: null, qty: '1', price: null }] })); setOpen(null); }} /></Dialog>}
    {open === 'cash' && <Dialog title="Take cash" onClose={() => setOpen(null)}><Cash total={sums.total} busy={save.isPending} take={(got) => pay(true, 'CASH', got)} /></Dialog>}
    {open === 'online' && <Dialog title="Pay by UPI" onClose={() => setOpen(null)}><div className="space-y-5">{shop.upiId ? <><UpiQr shop={shop} paise={sums.total} /><p className="text-center text-muted">This app is not told when the money arrives. Check your bank or UPI app first.</p></> : <p>Collect {rupees(sums.total)} the way you usually do. To show a QR code here, add your UPI ID in <Link href="/app/settings?tab=shop" className="font-medium text-petrol underline">Shop details</Link>.</p>}<Button autoFocus className="w-full" busy={save.isPending} onClick={() => pay(true, 'ONLINE')}>I received {rupees(sums.total)}</Button></div></Dialog>}
    {open === 'later' && cart.party && <Dialog title="Write in their khata" onClose={() => setOpen(null)}><p className="mb-4"><b translate="no" className="font-semibold">{cart.party.name}</b> pays {rupees(sums.total)} later. It is added to what they owe.</p>{cart.party.creditLimitPaise !== null && cart.party.balancePaise + sums.total > cart.party.creditLimitPaise && <p className="mb-4 rounded-lg bg-marigold-soft px-3 py-2">This goes over their credit limit of {rupees(cart.party.creditLimitPaise)}.</p>}<Button autoFocus className="w-full" busy={save.isPending} onClick={() => pay(false)}>Save bill</Button></Dialog>}
    {done && <Done d={done} next={next} />}
    {asking && <AskApproval kind="BILL" reason={asking.reason} body={{ bill: asking.bill }} close={() => setAsking(null)} sent={() => { setCart(fresh()); next(); }} />}
  </div>;
}
function Loose({ add }: { add: (name: string, paise: number) => void }) {
  const [amount, setAmount] = useState(''); const [name, setName] = useState('');
  const paise = toPaise(amount);
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (paise) add(name.trim() || 'Goods', paise); }}><Field label="Amount" error={amount && !paise ? 'Enter an amount like 250 or 120+45' : null}><AmountInput big autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} /></Field><Field label="What is it?" hint="Printed on the bill"><Input maxLength={160} placeholder="Goods" value={name} onChange={(e) => setName(e.target.value)} /></Field><Button type="submit" className="w-full" disabled={!paise}>Add to bill</Button></form>;
}
/** The notes someone is likely to hand over for this total. */
const notes = (total: number) => [...new Set([10_00, 50_00, 100_00, 200_00, 500_00].map((n) => Math.ceil(total / n) * n))].filter((n) => n > total).slice(0, 4);
function Cash({ total, busy, take }: { total: number; busy: boolean; take: (got: number) => void }) {
  const [text, setText] = useState('');
  const got = text ? toPaise(text) : total;
  const ok = got !== null && got >= total;
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (ok && !busy) take(got); }}>
    <div className="flex items-baseline justify-between"><span className="text-muted">To pay</span><span className="figure text-4xl">{rupees(total)}</span></div>
    <Field label="Cash given" hint="Leave empty when it is exact" error={ok ? null : `Enter at least ${rupees(total)}`}><AmountInput big autoFocus value={text} onChange={(e) => setText(e.target.value)} /></Field>
    <div className="flex flex-wrap gap-2">{notes(total).map((n) => <Button key={n} small tone="plain" onClick={() => setText(String(n / 100))}>{rupees(n)}</Button>)}</div>
    {ok && got > total && <p className="flex items-baseline justify-between rounded-lg bg-got-soft px-4 py-3"><span className="font-medium">Give back</span><span className="figure text-3xl text-got">{rupees(got - total)}</span></p>}
    <Button type="submit" className="w-full" busy={busy} disabled={!ok}>Cash received</Button></form>;
}
function Done({ d, next }: { d: { bill: Bill; back: number }; next: () => void }) {
  const [print, setPrint] = useState(false);
  const tell = useTell();
  const { bill: b, back } = d;
  return <><Dialog title="Bill saved" onClose={next}><div className="space-y-4">
    <div className="flex items-baseline justify-between"><span className="text-muted">Bill {b.number}</span><span className="money text-xl">{rupees(b.totalPaise)}</span></div>
    {back > 0 && <p className="flex items-baseline justify-between rounded-lg bg-got-soft px-4 py-3"><span className="font-medium">Give back</span><span className="figure text-4xl text-got">{rupees(back)}</span></p>}
    <Button autoFocus className="w-full" onClick={next}>Next customer</Button>
    <div className="grid grid-cols-3 gap-2 *:!px-2"><Button tone="plain" onClick={() => setPrint(true)}><Icon name="print" />Print</Button><Button tone="plain" onClick={() => { next(); tell('bills', b.id, true); }}><Icon name="send" />Send</Button><Link href={`/app/bills/view?id=${b.id}`} onClick={next} className={btn('plain')}>Open bill</Link></div></div></Dialog>
    {print && <PrintDialog billId={b.id} close={() => setPrint(false)} />}</>;
}
