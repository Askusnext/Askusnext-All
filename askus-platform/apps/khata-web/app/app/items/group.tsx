'use client';
import Link from 'next/link';
import { type FormEvent, useMemo, useState } from 'react';
import { GST_RATES, UNITS, fromPaise, qty, rupees, toMilli, toPaise } from '@/lib/format';
import { Picture, usePhoto } from '@/lib/photo';
import { useGet, useSave, useShop } from '@/lib/shop';
import type { Item, ItemGroup } from '@/lib/types';
import { AmountInput, Button, Check, Dialog, Field, Input, Load, Select, Textarea, cx } from '@/lib/ui';

export function GroupView({ id, close }: { id: string; close: () => void }) {
  const { can } = useShop();
  const [edit, setEdit] = useState(false);
  const q = useGet<ItemGroup>(`/item-groups/${id}`);
  const g = q.data;
  return edit && g ? <Dialog wide title={`Change ${g.name}`} onClose={() => setEdit(false)}><GroupForm group={g} done={() => setEdit(false)} /></Dialog>
    : <Dialog side title={g?.name ?? 'Item'} onClose={close}><Load q={q}>{g && <>
      {g.items[0]?.photoFileId && <Picture id={g.items[0].photoFileId} alt={g.name} className="mb-4 h-44 w-full rounded-xl object-cover" />}
      <p className="mb-4"><span className="text-muted">In stock, all together</span><b className="figure mt-1 block text-[42px]">{qty(g.items.reduce((s, i) => s + Math.max(i.stockMilli, 0), 0))} {g.items[0]?.unit}</b></p>
      <ul className="mb-5 border-b border-line">{g.items.map((i) => <li key={i.id} className="border-t border-line"><Link href={`/app/items?id=${i.id}`} scroll={false} className="flex items-center justify-between gap-4 py-2.5 hover:underline"><span><span className="block font-medium">{i.options!.join(', ')}</span><span className="block text-sm text-muted">{rupees(i.salePricePaise)}</span></span><b className="money">{qty(i.stockMilli)}</b></Link></li>)}</ul>
      {can('items') && <Button onClick={() => setEdit(true)}>Change sizes, colours and prices</Button>}</>}</Load></Dialog>;
}

interface Own { sale?: string; buy?: string; opening?: string; low?: string; barcode?: string; on?: boolean }
const words = (s: string) => [...new Map(s.split(',').map((x) => x.trim()).filter(Boolean).map((x) => [x.toLowerCase(), x])).values()];
const keyOf = (o: string[]) => o.join('\u0001').toLowerCase();
/** Name what differs, list the choices, and there is one line for each mix of them. A line can be switched off when it is not sold. */
export function GroupForm({ group, done }: { group?: ItemGroup; done: () => void }) {
  const first = group?.items[0];
  const [v, setV] = useState({ name: group?.name ?? '', unit: first?.unit ?? 'pcs', hsn: first?.hsn ?? '', category: first?.category ?? '', description: first?.description ?? '', sale: '', buy: '' });
  const [gstBps, setGst] = useState(first?.gstBps ?? 0); const [taxInclusive, setInc] = useState(first?.taxInclusive ?? false); const [trackBatches, setTrack] = useState(first?.trackBatches ?? false); const [online, setOnline] = useState(first?.online ?? false);
  const [names, setNames] = useState<[name: string, values: string][]>(() => (group ? group.optionNames.map((n, x) => [n, [...new Set(group.items.map((i) => i.options![x]))].join(', ')]) : [['Size', ''], ['Colour', '']]));
  const [own, setOwn] = useState<Record<string, Own>>({});
  const photo = usePhoto(first?.photoFileId, 900);
  const had = useMemo(() => new Map((group?.items ?? []).map((i) => [keyOf(i.options!), i])), [group]);
  const oldWords = useMemo(() => (group?.optionNames ?? []).map((_, x) => new Set(group!.items.map((i) => i.options![x].toLowerCase()))), [group]);
  const used = names.map(([name, values], x) => ({ x, name: name.trim(), values: words(values) })).filter((o) => o.name || o.values.length);
  const mixes = useMemo(() => {
    const lists = used.map((o) => o.values);
    return !lists.length || lists.some((l) => !l.length) ? [] : lists.reduce<string[][]>((all, l) => all.flatMap((a) => l.map((b) => [...a, b])), [[]]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(used)]);
  // In a set that is already there, a mix nobody added before starts switched off, unless its size or colour is new.
  const rows = mixes.map((options) => { const key = keyOf(options), item = had.get(key), o = own[key] ?? {}; return { options, key, item, o, on: o.on ?? (!group || !!item || options.some((w, x) => !oldWords[x]?.has(w.toLowerCase()))) }; });
  const live = rows.filter((r) => r.on);
  const gone = (group?.items ?? []).filter((i) => !live.some((r) => r.item?.id === i.id));
  const put = (key: string, p: Own) => setOwn({ ...own, [key]: { ...own[key], ...p } });
  const text = (k: keyof typeof v) => ({ value: v[k], onChange: (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value }) });
  const sale = (r: (typeof rows)[number]) => r.o.sale ?? (r.item ? fromPaise(r.item.salePricePaise) : ''), buy = (r: (typeof rows)[number]) => r.o.buy ?? (r.item ? fromPaise(r.item.purchasePricePaise) : '');
  const badRow = (r: (typeof rows)[number]) => toPaise(sale(r) || v.sale || '0') === null || toPaise(buy(r) || v.buy || '0') === null || toMilli(r.o.opening || '0') === null || toMilli(r.o.low || '0') === null;
  const problem = used.some((o) => !o.name) ? 'Say what differs, such as Size.' : used.some((o) => !o.values.length) ? `List the choices for ${used.find((o) => !o.values.length)!.name}, with commas between.` : used.length < 1 ? 'Say what differs, such as Size, and list the choices.' : mixes.length > 100 ? `That makes ${mixes.length} kinds. A set can have up to 100.` : !live.length ? 'Leave at least one kind switched on.' : live.some(badRow) ? 'One of the prices or numbers is not right.' : null;
  const save = useSave<void>(async (_, call) => call(group ? 'PUT' : 'POST', `/item-groups${group ? `/${group.id}` : ''}`, {
    name: v.name, optionNames: used.map((o) => o.name), unit: v.unit, hsn: v.hsn, category: v.category, description: v.description, gstBps, taxInclusive, trackBatches, online, photoFileId: await photo.upload(),
    variants: live.map((r) => ({ itemId: r.item?.id, options: r.item?.options ?? r.options, salePricePaise: toPaise(sale(r) || v.sale || '0'), purchasePricePaise: toPaise(buy(r) || v.buy || '0'), barcode: r.o.barcode ?? r.item?.barcode ?? '', sku: r.item?.sku ?? '', lowStockMilli: r.o.low !== undefined ? toMilli(r.o.low || '0') : r.item?.lowStockMilli ?? 0, ...(r.item ? {} : { openingMilli: toMilli(r.o.opening || '0') }) })),
    ...(gone.length ? { removeIds: gone.map((i) => i.id) } : {}),
  }), { say: group ? 'Changes saved' : 'Items added', then: done });
  return <form className="space-y-5" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!problem) save.mutate(); }}>
    <Field label="Name"><Input required autoFocus={!group} maxLength={80} placeholder="Cotton T-shirt" {...text('name')} /></Field>
    <fieldset><legend className="mb-1.5 text-[15px] font-medium">What differs, and the choices</legend><div className="space-y-2">{names.map(([name, values], x) => <div key={x} className="grid grid-cols-[1fr_2fr] gap-2"><Input aria-label={`What differs, ${x + 1}`} maxLength={30} placeholder={['Size', 'Colour', 'Material'][x]} disabled={!!group} value={name} onChange={(e) => setNames(names.map((n, y) => (y === x ? [e.target.value, n[1]] : n)))} /><Input aria-label={`Choices for ${name || 'this'}`} placeholder={['S, M, L, XL', 'Red, Blue', 'Cotton, Silk'][x]} value={values} onChange={(e) => setNames(names.map((n, y) => (y === x ? [n[0], e.target.value] : n)))} /></div>)}</div>
      <p className="mt-1.5 text-sm text-muted">Put a comma between choices. {group ? 'Taking a choice out archives those items; their history stays.' : 'Leave a row empty if only one thing differs.'}</p>
      {!group && names.length < 3 && <Button small tone="quiet" onClick={() => setNames([...names, ['', '']])}>Add something else that differs</Button>}</fieldset>
    <div className="grid grid-cols-2 gap-4 sm:grid-cols-4"><Field label={group ? 'Price for new ones' : 'Sale price'}><AmountInput {...text('sale')} /></Field><Field label={group ? 'Cost of new ones' : 'Purchase price'}><AmountInput {...text('buy')} /></Field><Field label="Unit"><Input required list="group-units" maxLength={12} {...text('unit')} /></Field><Field label="GST"><Select value={gstBps} onChange={(e) => setGst(Number(e.target.value))}>{[...new Set([...GST_RATES, gstBps])].map((r) => <option key={r} value={r}>{r / 100}%</option>)}</Select></Field></div><datalist id="group-units">{UNITS.map((u) => <option key={u} value={u} />)}</datalist>
    {rows.length > 0 && rows.length <= 100 && <section><h3 className="font-semibold">{live.length} {live.length === 1 ? 'kind' : 'kinds'}</h3><p className="mb-2 text-sm text-muted">Fill in a price only where it is different. Untick what you do not sell.</p>
      <ul className="border-b border-line">{rows.map((r) => <li key={r.key} className="border-t border-line py-3"><label className="flex cursor-pointer items-center gap-3 font-medium"><input type="checkbox" checked={r.on} onChange={(e) => put(r.key, { on: e.target.checked })} className="size-5 accent-petrol" /><span className={cx(!r.on && 'text-muted')}>{r.options.join(', ')}</span>{r.item && <span className="ml-auto text-sm font-normal text-muted">{qty(r.item.stockMilli)} in stock</span>}</label>
        {r.on && <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_0.8fr_1.4fr]"><AmountInput aria-label={`Sale price of ${r.options.join(' ')}`} placeholder={v.sale || 'Price'} value={sale(r)} onChange={(e) => put(r.key, { sale: e.target.value })} /><AmountInput aria-label={`Purchase price of ${r.options.join(' ')}`} placeholder={v.buy || 'Cost'} value={buy(r)} onChange={(e) => put(r.key, { buy: e.target.value })} />
          {r.item ? <Input aria-label={`Warn when ${r.options.join(' ')} is at`} inputMode="decimal" placeholder="Warn at" value={r.o.low ?? (r.item.lowStockMilli ? String(r.item.lowStockMilli / 1000) : '')} onChange={(e) => put(r.key, { low: e.target.value })} /> : <Input aria-label={`Stock of ${r.options.join(' ')} now`} inputMode="decimal" placeholder="Stock now" value={r.o.opening ?? ''} onChange={(e) => put(r.key, { opening: e.target.value })} />}
          <Input aria-label={`Barcode of ${r.options.join(' ')}`} maxLength={48} placeholder="Barcode" value={r.o.barcode ?? r.item?.barcode ?? ''} onChange={(e) => put(r.key, { barcode: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} /></div>}</li>)}</ul></section>}
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2"><Check label="Sale price includes GST" checked={taxInclusive} onChange={(e) => setInc(e.target.checked)} /><Check label="Show in my online shop" checked={online} onChange={(e) => setOnline(e.target.checked)} /><Check label="Track batches and expiry dates" checked={trackBatches} onChange={(e) => setTrack(e.target.checked)} /></div>
    <details open={!!(first?.hsn || first?.category || first?.description || first?.photoFileId)}><summary className="cursor-pointer font-medium text-petrol">Photo, HSN and category</summary><div className="mt-3 space-y-4"><Field label={first?.photoFileId ? 'Replace photo' : 'Photo'}>{photo.input}</Field><div className="grid grid-cols-2 gap-4"><Field label="HSN or SAC"><Input inputMode="numeric" maxLength={8} {...text('hsn')} /></Field><Field label="Category"><Input maxLength={60} {...text('category')} /></Field></div><Field label="Description" hint="Shown to buyers in your online shop"><Textarea maxLength={500} {...text('description')} /></Field></div></details>
    {gone.length > 0 && <p className="rounded-lg bg-marigold-soft px-4 py-3 text-[15px]">{gone.map((i) => i.options!.join(', ')).join('; ')} will be archived.</p>}
    {problem && (v.name || group) && <p className="text-[15px] text-muted">{problem}</p>}
    <Button type="submit" className="w-full" disabled={!!problem} busy={save.isPending}>{group ? 'Save changes' : `Add ${live.length || ''} ${live.length === 1 ? 'item' : 'items'}`}</Button></form>;
}
