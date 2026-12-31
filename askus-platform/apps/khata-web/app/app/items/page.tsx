'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useDeferredValue, useEffect, useState } from 'react';
import { download } from '@/lib/api';
import { GST_RATES, UNITS, fromPaise, niceDay, qty, rupees, toMilli, toPaise, today } from '@/lib/format';
import { Icon } from '@/lib/icon';
import { Menu } from '@/lib/menu';
import { Picture, usePhoto } from '@/lib/photo';
import { ScanButton } from '@/lib/pick';
import { useGet, useSave, useShop } from '@/lib/shop';
import type { Item, Place } from '@/lib/types';
import { GroupForm, GroupView } from './group';
import { AmountInput, Button, Check, Choice, DateInput, Dialog, Empty, Facts, Field, Input, Load, PageHead, SearchInput, Select, Tabs, Tag, Textarea, btn, cx, useToast } from '@/lib/ui';

const low = (i: Item) => i.kind === 'PRODUCT' && i.stockMilli <= i.lowStockMilli && (i.lowStockMilli > 0 || i.stockMilli < 0);
const PAGE = 200;
export default function Items() {
  const { can } = useShop();
  const router = useRouter();
  const params = useSearchParams();
  const id = params.get('id'), group = params.get('group');
  const [tab, setTab] = useState<'all' | 'low' | 'service' | 'archived'>(params.get('tab') === 'archived' ? 'archived' : 'all');
  const [search, setSearch] = useState('');
  const term = useDeferredValue(search.trim());
  const [limit, setLimit] = useState(PAGE);
  const [adding, setAdding] = useState<'one' | 'set' | null>(null);
  const [labels, setLabels] = useState<Map<string, Item> | null>(null);
  // Filters that the server does not know look through the whole list.
  const all = tab === 'low' || tab === 'service';
  const q = useGet<Item[]>(`/items?${new URLSearchParams({ archived: String(tab === 'archived'), q: term, limit: String(all ? 5000 : limit + 1) })}`);
  useEffect(() => setLimit(PAGE), [tab, term]);
  const rows = (q.data ?? []).filter((i) => (tab === 'low' ? low(i) : tab === 'service' ? i.kind === 'SERVICE' : true)).slice(0, all ? 5000 : limit);
  // The sizes and colours of one thing are one row, except where each has to be seen on its own.
  const folded = tab === 'all' && !term && !labels;
  const list = folded ? [...rows.reduce((m, i) => { const k = i.groupId ?? i.id; m.set(k, [...(m.get(k) ?? []), i]); return m; }, new Map<string, Item[]>()).values()] : rows.map((i) => [i]);
  const toggle = (i: Item) => setLabels((m) => { const n = new Map(m); if (!n.delete(i.id)) n.set(i.id, i); return n; });
  const open = (i: Item) => (labels ? toggle(i) : router.push(`/app/items?id=${i.id}`, { scroll: false }));
  return <>
    <PageHead title="Items and stock">{can('items') && <><Menu rows={[{ label: 'Add with sizes or colours', run: () => setAdding('set') }, { label: 'Bring items from a file', href: '/app/import' }, { label: 'Barcode labels', run: () => setLabels(new Map()) }, { label: 'Price lists', href: '/app/items/prices' }, { label: 'Places', href: '/app/items/places' }]} /><Link href="/app/items/count" className={btn('plain')}>Count stock</Link><Button onClick={() => setAdding('one')}><Icon name="plus" />Add item</Button></>}</PageHead>
    <Tabs label="Filter" value={tab} onChange={setTab} options={[['all', 'All'], ['low', 'Low stock'], ['service', 'Services'], ['archived', 'Archived']]} />
    <div className="my-4 flex gap-2"><SearchInput aria-label="Search items" placeholder="Name, barcode, code or HSN" value={search} onChange={(e) => setSearch(e.target.value)} className="min-w-0 flex-1 md:max-w-md" /><ScanButton onCode={setSearch} /></div>
    {labels && <Labels picked={labels} close={() => setLabels(null)} />}
    <Load q={q}>{rows.length ? <><table className="w-full tabular-nums"><thead><tr className="text-left text-sm text-muted">{labels && <th className="w-8"><span className="sr-only">Choose</span></th>}<th className="px-2 pb-2 font-medium">Item</th><th className="px-2 pb-2 text-right font-medium">Sale price</th><th className="hidden px-2 pb-2 text-right font-medium sm:table-cell">Purchase price</th><th className="px-2 pb-2 text-right font-medium">In stock</th></tr></thead><tbody>{list.map((set) => { const i = set[0]; return set.length > 1 ? <SetRow key={set[0].groupId} set={set} open={() => router.push(`/app/items?group=${set[0].groupId}`, { scroll: false })} /> : <tr key={i.id} className={cx('border-t border-line hover:bg-paper/60', labels?.has(i.id) && 'bg-petrol-soft')}>{labels && <td className="pl-2"><input type="checkbox" aria-label={`Choose ${i.name}`} checked={labels.has(i.id)} onChange={() => toggle(i)} className="size-5 accent-petrol" /></td>}<td className="px-2"><button type="button" onClick={() => open(i)} className="w-full cursor-pointer py-2.5 text-left font-medium"><span translate="no">{i.name}</span>{(i.category || i.online) && <span className="block text-sm font-normal text-muted">{[i.category, i.online && 'in online shop'].filter(Boolean).join(', ')}</span>}</button></td><td className="px-2 text-right">{rupees(i.salePricePaise)}</td><td className="hidden px-2 text-right sm:table-cell">{rupees(i.purchasePricePaise)}</td><td className="money px-2 text-right">{low(i) && <i title="Low stock" className="mr-2 inline-block size-2 rounded-full bg-marigold" />}{i.kind === 'SERVICE' ? <span className="font-normal text-muted">Service</span> : `${qty(i.stockMilli)} ${i.unit}`}</td></tr>; })}</tbody></table>
      {!all && (q.data?.length ?? 0) > limit && <Button tone="plain" className="mt-3 w-full" disabled={q.isFetching} onClick={() => setLimit(limit + PAGE)}>Show more items</Button>}</>
      : search || tab !== 'all' ? <Empty title="No items here">{tab === 'low' ? 'Every item is above its low stock level.' : 'Try another search or filter.'}</Empty>
      : <Empty title="No items yet" action={can('items') && <Button onClick={() => setAdding('one')}>Add item</Button>}>Add what you sell once, then pick it on bills. Stock goes down as you sell.</Empty>}</Load>
    {adding === 'one' && <Dialog title="Add item" onClose={() => setAdding(null)}><ItemForm done={() => setAdding(null)} /></Dialog>}
    {adding === 'set' && <Dialog wide title="Add with sizes or colours" onClose={() => setAdding(null)}><GroupForm done={() => setAdding(null)} /></Dialog>}
    {group && <GroupView key={group} id={group} close={() => router.push('/app/items', { scroll: false })} />}
    {id && <Detail key={id} id={id} close={() => router.push('/app/items', { scroll: false })} />}
  </>;
}
function SetRow({ set, open }: { set: Item[]; open: () => void }) {
  const prices = set.map((i) => i.salePricePaise), costs = set.map((i) => i.purchasePricePaise);
  const span = (p: number[]) => { const a = Math.min(...p), b = Math.max(...p); return a === b ? rupees(a) : `${rupees(a)} to ${rupees(b)}`; };
  return <tr className="border-t border-line hover:bg-paper/60"><td className="px-2"><button type="button" onClick={open} className="w-full cursor-pointer py-2.5 text-left font-medium">{set[0].groupName}<span className="block text-sm font-normal text-muted">{[`${set.length} kinds`, set[0].category, set[0].online && 'in online shop'].filter(Boolean).join(', ')}</span></button></td><td className="px-2 text-right">{span(prices)}</td><td className="hidden px-2 text-right sm:table-cell">{span(costs)}</td><td className="money px-2 text-right">{set.some(low) && <i title="Some are low" className="mr-2 inline-block size-2 rounded-full bg-marigold" />}{qty(set.reduce((s, i) => s + i.stockMilli, 0))} {set[0].unit}</td></tr>;
}
function Labels({ picked, close }: { picked: Map<string, Item>; close: () => void }) {
  const { base } = useShop();
  const toast = useToast();
  const [copies, setCopies] = useState('1');
  const [code, setCode] = useState<'BAR' | 'QR'>('BAR');
  const each = /^\d{1,3}$/.test(copies) ? Number(copies) : 0;
  const make = useSave<void>(async (_, call) => {
    // An item without a barcode gets one of the shop's own first.
    for (const i of picked.values()) if (!i.barcode) await call('POST', `/items/${i.id}/barcode`);
    await download(`${base}/items/labels`, { code, rows: [...picked.keys()].map((itemId) => ({ itemId, copies: each })) });
  }, { then: () => { toast('Labels downloaded'); close(); } });
  return <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl bg-paper p-4"><p className="min-w-52 flex-1"><b className="block font-semibold">{picked.size ? `${picked.size} ${picked.size === 1 ? 'item' : 'items'} chosen` : 'Choose items for labels'}</b><span className="text-[15px] text-muted">Prints 24 to an A4 sheet, with name, code and price. Items without a barcode get one. A QR code holds the same number and is easier to scan with a phone.</span></p><div className="w-52"><Choice label="Kind of code" value={code} onChange={setCode} options={[['BAR', 'Barcode'], ['QR', 'QR code']]} /></div><Field label="Labels for each"><Input inputMode="numeric" value={copies} onChange={(e) => setCopies(e.target.value)} className="!w-28" /></Field><Button disabled={!picked.size || !each || each > 200 || picked.size > 100} busy={make.isPending} onClick={() => make.mutate()}>Download PDF</Button><Button tone="plain" onClick={close}>Close</Button></div>;
}
function Detail({ id, close }: { id: string; close: () => void }) {
  const { can } = useShop();
  const q = useGet<Item>(`/items/${id}`);
  const [mode, setMode] = useState<'view' | 'edit' | 'IN' | 'OUT'>('view');
  const i = q.data;
  const archive = useSave<boolean>((on, call) => call(on ? 'DELETE' : 'POST', `/items/${id}${on ? '' : '/restore'}`), { say: 'Saved', then: close });
  const code = useSave<void>((_, call) => call('POST', `/items/${id}/barcode`), { say: 'Barcode made' });
  const levels = i?.levels ?? [];
  const split = levels.length > 1 || levels.some((l) => l.locationId || l.batchNo);
  return <Dialog side title={i?.name ?? 'Item'} onClose={close}><Load q={q}>{i && (mode === 'edit' ? <ItemForm item={i} done={() => setMode('view')} /> : mode !== 'view' ? <StockForm item={i} reason={mode} done={() => setMode('view')} /> : <>
    {i.photoFileId && <Picture id={i.photoFileId} alt={i.name} className="mb-4 h-44 w-full rounded-xl object-cover" />}
    {i.kind === 'PRODUCT' && <p className="mb-4"><span className="text-muted">In stock</span><b className="figure mt-1 block text-[42px]">{qty(i.stockMilli)} {i.unit}</b>{low(i) && <span className="mt-2 inline-block rounded-md bg-marigold-soft px-2 py-0.5 text-[15px] font-medium">Low stock</span>}</p>}
    {split && <ul className="mb-4 border-b border-line">{levels.map((l) => { const soon = l.expiryDate && l.expiryDate <= today(); return <li key={`${l.locationId}${l.batchNo}`} className="flex justify-between gap-4 border-t border-line py-2"><span>{l.locationName ?? 'Shop'}{l.batchNo && <span className="block text-sm text-muted">Batch {l.batchNo}{l.expiryDate && `, ${soon ? 'expired' : 'expires'} ${niceDay(l.expiryDate)}`}</span>}</span><b className="money">{qty(l.qtyMilli)}</b></li>; })}</ul>}
    <Facts className="mb-4" rows={[...(i.optionNames ?? []).map((n, x) => [n, i.options![x]] as const), ['Sale price', `${rupees(i.salePricePaise)}${i.taxInclusive ? ', GST included' : ''}`], ['Purchase price', rupees(i.purchasePricePaise)], ['GST', `${i.gstBps / 100}%`], ['Barcode', i.barcode], ['HSN or SAC', i.hsn], ['Code', i.sku], ['Online shop', i.online && 'Shown']]} />
    {can('items') && <div className="mb-5 flex flex-wrap gap-2">{i.archivedAt ? <Button small busy={archive.isPending} onClick={() => archive.mutate(false)}>Restore</Button> : <>{i.kind === 'PRODUCT' && <><Button small onClick={() => setMode('IN')}>Stock in</Button><Button small tone="plain" onClick={() => setMode('OUT')}>Stock out</Button></>}<Button small tone="plain" onClick={() => setMode('edit')}>Edit</Button>{i.groupId && <Link href={`/app/items?group=${i.groupId}`} scroll={false} className={btn('plain', true)}>All sizes and colours</Link>}{!i.barcode && i.kind === 'PRODUCT' && <Button small tone="plain" busy={code.isPending} onClick={() => code.mutate()}>Make a barcode</Button>}<Button small tone="danger" busy={archive.isPending} onClick={() => archive.mutate(true)}>Archive</Button></>}</div>}
    {i.kind === 'PRODUCT' && can('orders') && <Suppliers id={id} unit={i.unit} />}
    {!!i.moves?.length && <><h3 className="mb-1 font-semibold">Stock history</h3><ul>{i.moves.map((m) => <li key={m.id} className="flex justify-between gap-4 border-t border-line py-2"><span>{m.billNumber ? <Link href={`/app/bills/view?id=${m.billId}`} className="underline decoration-line underline-offset-4">Bill {m.billNumber}</Link> : m.note ?? (m.reason === 'IN' ? 'Stock in' : m.reason === 'TRANSFER' ? 'Moved' : m.reason === 'OPENING' ? 'Opening stock' : 'Stock out')}<span className="block text-sm text-muted">{[niceDay(m.moveDate), m.locationName, m.batchNo && `batch ${m.batchNo}`].filter(Boolean).join(', ')}</span></span><b className="money">{m.qtyMilli > 0 ? '+' : ''}{qty(m.qtyMilli)}</b></li>)}</ul></>}
  </>)}</Load></Dialog>;
}
interface Bought { partyId: string; partyName: string; lastPaise: number; lowestPaise: number; lastDate: string; boughtCount: number; cheapestPaise: number; supplierCount: number }
/** What each supplier last charged, cheapest first. */
function Suppliers({ id, unit }: { id: string; unit: string }) {
  const rows = useGet<Bought[]>(`/items/${id}/suppliers`).data;
  if (!rows?.length) return null;
  return <section className="mb-5"><h3 className="mb-1 font-semibold">{rows.length > 1 ? 'Which supplier is cheaper' : 'Bought from'}</h3><ul className="border-b border-line">{rows.map((r) => <li key={r.partyId} className="flex justify-between gap-4 border-t border-line py-2"><span><Link translate="no" href={`/app/khata?id=${r.partyId}`} className="hover:underline">{r.partyName}</Link>{r.lastPaise === r.cheapestPaise && rows.some((x) => x.lastPaise > r.lastPaise) && <span className="ml-2"><Tag>Cheapest</Tag></span>}<span className="block text-sm text-muted">Last on {niceDay(r.lastDate)}{r.lowestPaise < r.lastPaise && `, once at ${rupees(r.lowestPaise)}`}</span></span><b className="money">{rupees(r.lastPaise)}</b></li>)}</ul><p className="mt-1 text-sm text-muted">Price for 1 {unit}, before GST</p></section>;
}
function StockForm({ item, reason, done }: { item: Item; reason: 'IN' | 'OUT'; done: () => void }) {
  const [amount, setAmount] = useState(''); const [note, setNote] = useState(''); const [moveDate, setDate] = useState(today()); const [locationId, setPlace] = useState(''); const [batchNo, setBatch] = useState(''); const [expiryDate, setExpiry] = useState('');
  const places = useGet<Place[]>('/locations');
  const milli = toMilli(amount);
  const save = useSave<void>((_, call) => call('POST', `/items/${item.id}/stock`, { reason, qtyMilli: milli, note, moveDate, locationId: locationId || undefined, ...(batchNo ? { batchNo, expiryDate: expiryDate || undefined } : {}) }), { say: 'Stock updated', then: done });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (milli) save.mutate(); }}><Field label={`Quantity to ${reason === 'IN' ? 'add' : 'take out'}, in ${item.unit}`}><Input autoFocus required inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
    {!!places.data?.length && <Field label="Place"><Select value={locationId} onChange={(e) => setPlace(e.target.value)}><option value="">Shop</option>{places.data.map((p) => <option translate="no" key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>}
    {item.trackBatches && (reason === 'IN' ? <div className="grid grid-cols-2 gap-4"><Field label="Batch number"><Input required maxLength={40} value={batchNo} onChange={(e) => setBatch(e.target.value)} /></Field><Field label="Expiry date"><DateInput value={expiryDate} onChange={(e) => setExpiry(e.target.value)} /></Field></div>
      : <Field label="Batch" hint="Left empty, the batch that expires first goes out"><Select value={batchNo} onChange={(e) => setBatch(e.target.value)}><option value="">Expires first</option>{[...new Set(item.levels?.map((l) => l.batchNo).filter(Boolean))].map((b) => <option key={b}>{b}</option>)}</Select></Field>)}
    <Field label="Reason"><Input maxLength={300} placeholder={reason === 'IN' ? 'Found in recount' : 'Damaged, used in shop'} value={note} onChange={(e) => setNote(e.target.value)} /></Field><Field label="Date"><DateInput required value={moveDate} onChange={(e) => setDate(e.target.value)} /></Field><div className="flex gap-2"><Button type="submit" disabled={!milli} busy={save.isPending}>{reason === 'IN' ? 'Add stock' : 'Take out stock'}</Button><Button tone="plain" onClick={done}>Back</Button></div></form>;
}
function ItemForm({ item, done }: { item?: Item; done: () => void }) {
  const [kind, setKind] = useState<'PRODUCT' | 'SERVICE'>(item?.kind ?? 'PRODUCT');
  const [v, setV] = useState({ name: item?.name ?? '', unit: item?.unit ?? 'pcs', sku: item?.sku ?? '', barcode: item?.barcode ?? '', hsn: item?.hsn ?? '', category: item?.category ?? '', description: item?.description ?? '' });
  const [m, setM] = useState({ sale: fromPaise(item?.salePricePaise), buy: fromPaise(item?.purchasePricePaise), opening: '', low: item?.lowStockMilli ? String(item.lowStockMilli / 1000) : '', order: item?.reorderMilli ? String(item.reorderMilli / 1000) : '' });
  const [gstBps, setGst] = useState(item?.gstBps ?? 0); const [taxInclusive, setInc] = useState(item?.taxInclusive ?? false); const [trackBatches, setTrack] = useState(item?.trackBatches ?? false); const [online, setOnline] = useState(item?.online ?? false);
  const photo = usePhoto(item?.photoFileId, 900);
  const text = (k: keyof typeof v) => ({ value: v[k], onChange: (e: { target: { value: string } }) => setV({ ...v, [k]: e.target.value }) });
  const num = (k: keyof typeof m) => ({ value: m[k], onChange: (e: { target: { value: string } }) => setM({ ...m, [k]: e.target.value }) });
  const wrong = { sale: toPaise(m.sale || '0') === null, buy: toPaise(m.buy || '0') === null, opening: toMilli(m.opening || '0') === null, low: toMilli(m.low || '0') === null, order: toMilli(m.order || '0') === null };
  const save = useSave<void>(async (_, call) => {
    const body = { ...v, gstBps, taxInclusive, trackBatches, online, photoFileId: await photo.upload(), salePricePaise: toPaise(m.sale || '0'), purchasePricePaise: toPaise(m.buy || '0'), lowStockMilli: toMilli(m.low || '0'), reorderMilli: toMilli(m.order || '0') };
    return item ? call('PATCH', `/items/${item.id}`, body) : call('POST', '/items', { ...body, kind, openingMilli: toMilli(m.opening || '0') });
  }, { say: item ? 'Changes saved' : 'Item added', then: done });
  const product = kind === 'PRODUCT';
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!Object.values(wrong).some(Boolean)) save.mutate(); }}>
    {!item && <Choice label="Type" value={kind} onChange={setKind} options={[['PRODUCT', 'Product'], ['SERVICE', 'Service']]} />}
    <Field label="Name" hint={item?.groupId ? 'Named after its set. Change it under All sizes and colours.' : undefined}><Input required autoFocus={!item} maxLength={160} disabled={!!item?.groupId} {...text('name')} /></Field>
    <div className="grid grid-cols-2 gap-4">
      <Field label="Sale price" error={wrong.sale && 'Enter a price' || null}><AmountInput {...num('sale')} /></Field><Field label="Purchase price" error={wrong.buy && 'Enter a price' || null}><AmountInput {...num('buy')} /></Field>
      <Field label="Unit"><Input required list="units" maxLength={12} {...text('unit')} /></Field><Field label="GST"><Select value={gstBps} onChange={(e) => setGst(Number(e.target.value))}>{[...new Set([...GST_RATES, gstBps])].map((r) => <option key={r} value={r}>{r / 100}%</option>)}</Select></Field>
      {product && !item && <Field label="Stock now" error={wrong.opening && 'Enter a number' || null}><Input inputMode="decimal" {...num('opening')} /></Field>}
      {product && <><Field label="Warn when stock is" error={wrong.low && 'Enter a number' || null}><Input inputMode="decimal" {...num('low')} /></Field><Field label="Then order" error={wrong.order && 'Enter a number' || null}><Input inputMode="decimal" {...num('order')} /></Field></>}
    </div><datalist id="units">{UNITS.map((u) => <option key={u} value={u} />)}</datalist>
    <Check label="Sale price includes GST" checked={taxInclusive} onChange={(e) => setInc(e.target.checked)} />
    {product && <Check label="Track batches and expiry dates" hint="For medicine, food and other goods with a date" checked={trackBatches} onChange={(e) => setTrack(e.target.checked)} />}
    <div className="flex items-end gap-2"><div className="min-w-0 flex-1"><Field label="Barcode"><Input maxLength={48} placeholder="Scan or type" {...text('barcode')} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} /></Field></div><ScanButton onCode={(barcode) => setV({ ...v, barcode })} /></div>
    <Check label="Show in my online shop" hint="Turn the shop on under Online shop" checked={online} onChange={(e) => setOnline(e.target.checked)} />
    <details open={!!(item?.hsn || item?.sku || item?.category || item?.photoFileId || item?.description)}><summary className="cursor-pointer font-medium text-petrol">Photo, HSN, code and category</summary><div className="mt-3 space-y-4">
      <Field label={item?.photoFileId ? 'Replace photo' : 'Photo'}>{photo.input}</Field>
      <div className="grid grid-cols-2 gap-4"><Field label="HSN or SAC"><Input inputMode="numeric" maxLength={8} {...text('hsn')} /></Field><Field label="Item code"><Input maxLength={60} {...text('sku')} /></Field></div>
      <Field label="Category"><Input maxLength={60} {...text('category')} /></Field><Field label="Description" hint="Shown to buyers in your online shop"><Textarea maxLength={500} {...text('description')} /></Field></div></details>
    <Button type="submit" className="w-full" busy={save.isPending}>{item ? 'Save changes' : 'Add item'}</Button></form>;
}
