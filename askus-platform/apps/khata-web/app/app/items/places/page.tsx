'use client';
import { useRouter } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { niceDay, qty, toMilli, today } from '@/lib/format';
import { ItemPick, ScanButton } from '@/lib/pick';
import { useGet, useSave, useShop } from '@/lib/shop';
import type { Item, Place } from '@/lib/types';
import { Back, Button, DateInput, Dialog, Empty, Field, Input, Load, PageHead, Select, useToast } from '@/lib/ui';
import { api } from '@/lib/api';
import { useClientId } from '../../khata/forms';

export default function Places() {
  const router = useRouter();
  const { can } = useShop();
  const places = useGet<Place[]>('/locations');
  const moves = useGet<{ id: string; moveDate: string; note: string | null; fromName: string | null; toName: string | null; byName: string | null; lines: { name: string; unit: string; qtyMilli: number }[] }[]>('/transfers');
  const [open, setOpen] = useState<'new' | 'move' | Place | null>(null);
  const drop = useSave<string>((id, call) => call('DELETE', `/locations/${id}`), { say: 'Place removed' });
  return <><Back onClick={() => router.push('/app/items')}>Items and stock</Back><PageHead title="Stock places" note="Your shop is always there. Add a godown, a second counter or a van.">{can('items') && <><Button tone="plain" onClick={() => setOpen('new')}>Add place</Button><Button disabled={!places.data?.length} onClick={() => setOpen('move')}>Move stock</Button></>}</PageHead>
    <div className="grid grid-cols-1 gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,380px)_1fr]"><section><h2 className="mb-2 text-lg font-semibold">Places</h2><Load q={places}><ul className="border-b border-line"><li className="border-t border-line py-3 font-medium">Shop</li>{places.data?.map((p) => <li key={p.id} className="flex items-center justify-between gap-3 border-t border-line py-2"><span translate="no" className="font-medium">{p.name}</span>{can('items') && <span className="flex"><Button small tone="quiet" onClick={() => setOpen(p)}>Rename</Button><Button small tone="quiet" className="!text-gave" disabled={drop.isPending} onClick={() => drop.mutate(p.id)}>Remove</Button></span>}</li>)}</ul></Load><p className="mt-3 text-[15px] text-muted">See what each place holds in the report “Stock by place and batch”.</p></section>
      <section><h2 className="mb-2 text-lg font-semibold">Stock moved</h2><Load q={moves}>{moves.data?.length ? <ul className="border-b border-line">{moves.data.map((t) => <li key={t.id} className="border-t border-line py-3"><p className="flex flex-wrap justify-between gap-x-4 font-medium"><span>{t.fromName ?? 'Shop'} to {t.toName ?? 'Shop'}</span><span className="font-normal text-muted">{niceDay(t.moveDate)}</span></p><p className="text-[15px]">{t.lines.map((l) => `${l.name} ${qty(l.qtyMilli)} ${l.unit}`).join(', ')}</p><p className="text-sm text-muted">{[t.note, t.byName].filter(Boolean).join(', ')}</p></li>)}</ul> : <Empty title="Nothing moved yet">{places.data?.length ? 'Move stock when goods go from one place to another.' : 'Add a place first.'}</Empty>}</Load></section></div>
    {open === 'move' ? <Dialog wide title="Move stock" onClose={() => setOpen(null)}><MoveForm places={places.data!} done={() => setOpen(null)} /></Dialog> : open && <Dialog title={open === 'new' ? 'Add place' : 'Rename place'} onClose={() => setOpen(null)}><PlaceForm place={open === 'new' ? undefined : open} done={() => setOpen(null)} /></Dialog>}</>;
}
function PlaceForm({ place, done }: { place?: Place; done: () => void }) {
  const [name, setName] = useState(place?.name ?? '');
  const save = useSave<void>((_, call) => call(place ? 'PATCH' : 'POST', `/locations${place ? `/${place.id}` : ''}`, { name }), { say: 'Place saved', then: done });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}><Field label="Name"><Input required autoFocus maxLength={60} placeholder="Godown" value={name} onChange={(e) => setName(e.target.value)} /></Field><Button type="submit" className="w-full" busy={save.isPending}>Save place</Button></form>;
}
interface Row { key: number; item: Item | null; name: string; qty: string }
let n = 0;
const blank = (): Row => ({ key: ++n, item: null, name: '', qty: '' });
function MoveForm({ places, done }: { places: Place[]; done: () => void }) {
  const { base } = useShop();
  const toast = useToast();
  const clientId = useClientId();
  const [from, setFrom] = useState(''); const [to, setTo] = useState(places[0].id); const [moveDate, setDate] = useState(today()); const [note, setNote] = useState(''); const [rows, setRows] = useState([blank()]);
  const change = (key: number, p: Partial<Row>) => setRows((r) => r.map((x) => (x.key === key ? { ...x, ...p } : x)));
  const ids = rows.map((r) => r.item?.id);
  const ok = from !== to && rows.every((r) => r.item && toMilli(r.qty)) && new Set(ids).size === ids.length;
  const scan = async (code: string) => { const [i] = await api<Item[]>('GET', `${base}/items?${new URLSearchParams({ q: code, limit: '1' })}`).catch(() => []); if (i?.barcode !== code) return toast(`No item has the barcode ${code}`, true); setRows((r) => (r.some((x) => x.item?.id === i.id) ? r.map((x) => (x.item?.id === i.id ? { ...x, qty: String((toMilli(x.qty) ?? 0) / 1000 + 1) } : x)) : [...r.filter((x) => x.item), { ...blank(), item: i, name: i.name, qty: '1' }])); };
  const save = useSave<void>((_, call) => call('POST', '/transfers', { clientId, fromLocationId: from || null, toLocationId: to || null, moveDate, note, lines: rows.map((r) => ({ itemId: r.item!.id, qtyMilli: toMilli(r.qty) })) }), { say: 'Stock moved', then: done });
  const options = <><option value="">Shop</option>{places.map((p) => <option translate="no" key={p.id} value={p.id}>{p.name}</option>)}</>;
  return <form className="min-h-96 space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (ok) save.mutate(); }}><div className="grid grid-cols-1 gap-4 sm:grid-cols-3"><Field label="From"><Select value={from} onChange={(e) => setFrom(e.target.value)}>{options}</Select></Field><Field label="To" error={from === to ? 'Choose another place' : null}><Select value={to} onChange={(e) => setTo(e.target.value)}>{options}</Select></Field><Field label="Date"><DateInput required value={moveDate} onChange={(e) => setDate(e.target.value)} /></Field></div>
    {rows.map((r, i) => <div key={r.key} className="grid grid-cols-[1fr_110px_auto] items-end gap-2"><Field label={i ? `Item ${i + 1}` : 'Item'}><ItemPick products sells={false} required placeholder="Type, choose or scan" value={r.name} onText={(name) => change(r.key, { name, item: null })} onPick={(item) => change(r.key, { item, name: item.name })} /></Field><Field label={r.item?.unit ?? 'Quantity'}><Input required inputMode="decimal" value={r.qty} onChange={(e) => change(r.key, { qty: e.target.value })} /></Field><Button tone="quiet" className="!px-3 !text-gave" disabled={rows.length === 1} onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>Remove</Button></div>)}
    <div className="flex gap-2"><Button tone="plain" onClick={() => setRows([...rows, blank()])}>Add another item</Button><ScanButton keep onCode={scan} /></div>
    <Field label="Note"><Input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field><Button type="submit" className="w-full" disabled={!ok} busy={save.isPending}>Move stock</Button></form>;
}
