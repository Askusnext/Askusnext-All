'use client';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { rupees, toPaise } from '@/lib/format';
import { useGet, useSave, useShop } from '@/lib/shop';
import type { Item, PriceList } from '@/lib/types';
import { AmountInput, Back, Button, Dialog, Empty, Field, Input, Load, PageHead, SearchInput } from '@/lib/ui';

export default function Prices() {
  const router = useRouter();
  const { can } = useShop();
  const q = useGet<PriceList[]>('/price-lists');
  const [open, setOpen] = useState<string | null>(null);
  const edit = useGet<PriceList>(open && open !== 'new' ? `/price-lists/${open}` : null);
  const items = useGet<Item[]>(open ? '/items' : null);
  const drop = useSave<string>((id, call) => call('DELETE', `/price-lists/${id}`), { say: 'Price list deleted' });
  return <><Back onClick={() => router.push('/app/items')}>Items and stock</Back><PageHead title="Price lists" note="Special prices for some customers, such as hotels or wholesale buyers.">{can('items') && <Button onClick={() => setOpen('new')}>New price list</Button>}</PageHead>
    <Load q={q}>{q.data?.length ? <ul className="max-w-2xl border-b border-line">{q.data.map((l) => <li key={l.id} className="flex items-center justify-between gap-3 border-t border-line py-2.5"><span><b translate="no" className="block font-medium">{l.name}</b><span className="text-sm text-muted">{l.itemCount} special {l.itemCount === 1 ? 'price' : 'prices'}, used by {l.partyCount} {l.partyCount === 1 ? 'customer' : 'customers'}</span></span>{can('items') && <span className="flex gap-1"><Button small tone="plain" onClick={() => setOpen(l.id)}>Change</Button><Button small tone="quiet" className="!text-gave" disabled={drop.isPending} onClick={() => drop.mutate(l.id)}>Delete</Button></span>}</li>)}</ul>
      : <Empty title="No price lists yet" action={can('items') && <Button onClick={() => setOpen('new')}>New price list</Button>}>Make one, then choose it for a customer under Edit. Its prices fill in on their bills by themselves.</Empty>}</Load>
    {open && <Dialog wide title={open === 'new' ? 'New price list' : 'Change price list'} onClose={() => setOpen(null)}><Load q={items}>{open === 'new' ? <Form items={items.data ?? []} done={() => setOpen(null)} /> : <Load q={edit}>{edit.data?.id === open && <Form list={edit.data} items={items.data ?? []} done={() => setOpen(null)} />}</Load>}</Load></Dialog>}</>;
}
function Form({ list, items, done }: { list?: PriceList; items: Item[]; done: () => void }) {
  const [name, setName] = useState(list?.name ?? '');
  const [prices, setPrices] = useState<Record<string, string>>(() => Object.fromEntries((list?.items ?? []).map((i) => [i.itemId, String(i.pricePaise / 100)])));
  const [search, setSearch] = useState(''); const [off, setOff] = useState('');
  const t = search.trim().toLowerCase();
  const shown = items.filter((i) => !t || i.name.toLowerCase().includes(t) || i.barcode === t).slice(0, 100);
  const bad = Object.values(prices).some((p) => p && toPaise(p) === null);
  const cut = /^\d{1,2}(\.\d)?$/.test(off) ? Number(off) : null;
  // Tenths of a percent, worked out in whole paise.
  const fill = () => setPrices({ ...prices, ...Object.fromEntries(shown.map((i) => [i.id, String(Math.round((i.salePricePaise * (1000 - Math.round(cut! * 10))) / 1000) / 100)])) });
  const save = useSave<void>((_, call) => call(list ? 'PUT' : 'POST', `/price-lists${list ? `/${list.id}` : ''}`, { name, items: Object.entries(prices).filter(([, p]) => p).map(([itemId, p]) => ({ itemId, pricePaise: toPaise(p) })) }), { say: 'Price list saved', then: done });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!bad) save.mutate(); }}><Field label="Name"><Input required maxLength={60} placeholder="Hotels" autoFocus={!list} value={name} onChange={(e) => setName(e.target.value)} /></Field>
    <div className="flex flex-wrap items-end gap-2"><SearchInput aria-label="Search items" placeholder="Find an item" value={search} onChange={(e) => setSearch(e.target.value)} className="min-w-48 flex-1" /><Field label="Percent off"><Input inputMode="decimal" value={off} onChange={(e) => setOff(e.target.value)} className="!w-24" /></Field><Button tone="plain" disabled={cut === null || !shown.length} onClick={fill}>Fill {t ? 'these' : 'all shown'}</Button></div>
    <ul className="max-h-[46dvh] overflow-y-auto border-y border-line">{shown.map((i) => <li key={i.id} className="flex items-center justify-between gap-4 border-b border-line py-2 last:border-0"><span className="min-w-0"><span translate="no" className="block truncate font-medium">{i.name}</span><span className="text-sm text-muted">Usual price {rupees(i.salePricePaise)}</span></span><AmountInput aria-label={`Special price of ${i.name}`} placeholder="Usual" value={prices[i.id] ?? ''} aria-invalid={!!prices[i.id] && toPaise(prices[i.id]) === null} onChange={(e) => setPrices({ ...prices, [i.id]: e.target.value })} className="!w-36" /></li>)}{!shown.length && <li className="py-6 text-center text-muted">No items match</li>}</ul>
    {items.length > 100 && !t && <p className="text-sm text-muted">Showing the first 100 items. Search to reach the others.</p>}
    <Button type="submit" className="w-full" disabled={bad} busy={save.isPending}>Save price list</Button></form>;
}
