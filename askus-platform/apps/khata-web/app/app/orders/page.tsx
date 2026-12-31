'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { type ApiError, download } from '@/lib/api';
import { AskApproval } from '@/lib/approval';
import { GST_RATES, UNITS, fromPaise, niceDay, qty, rupees, taxLine, toMilli, toPaise, today } from '@/lib/format';
import { Icon } from '@/lib/icon';
import { ItemPick, PartyPick } from '@/lib/pick';
import { useGet, useSave, useShop } from '@/lib/shop';
import type { Item, Party, Place, PurchaseOrder } from '@/lib/types';
import { AmountInput, Back, Button, Choice, DateInput, Dialog, Empty, Facts, Field, Input, Load, PageHead, Panel, Select, Tag, btn, useToast } from '@/lib/ui';
import { useClientId } from '../khata/forms';

const STATE: Record<PurchaseOrder['status'], [string, boolean]> = { OPEN: ['Waiting for goods', true], PART: ['Part received', true], RECEIVED: ['Received', false], CANCELLED: ['Cancelled', false] };
export default function Orders() {
  const params = useSearchParams();
  const router = useRouter();
  const id = params.get('id');
  const q = useGet<PurchaseOrder[]>(id || params.get('new') ? null : '/purchase-orders');
  if (id) return <View key={id} id={id} back={() => router.push('/app/orders')} />;
  if (params.get('new')) return <NewOrder done={(o) => router.replace(o ? `/app/orders?id=${o}` : '/app/orders')} />;
  return <><PageHead title="Purchase orders" note="What you have ordered from suppliers, and what is still to come."><Link href="/app/orders?new=1" className={btn('ink')}><Icon name="plus" />New order</Link></PageHead>
    <Load q={q}>{q.data?.length ? <ul className="border-b border-line">{q.data.map((o) => <li key={o.id}><Link href={`/app/orders?id=${o.id}`} className="flex items-center gap-4 border-t border-line px-2 py-3 hover:bg-paper/60"><span className="min-w-0 flex-1"><span translate="no" className="block truncate font-medium">{o.partyName}</span><span className="block text-sm text-muted">{o.number}, {niceDay(o.orderDate)}{o.expectedDate && o.status !== 'RECEIVED' && o.status !== 'CANCELLED' && `, expected ${niceDay(o.expectedDate, { day: 'numeric', month: 'short' })}`}</span></span><Tag waits={STATE[o.status][1]}>{STATE[o.status][0]}</Tag><b className="money w-24 text-right text-[17px] sm:w-32">{rupees(o.totalPaise)}</b></Link></li>)}</ul>
      : <Empty title="No purchase orders yet" action={<Link href="/app/orders?new=1" className={btn('ink')}>New order</Link>}>Order from a supplier, send them the PDF, and receive the goods into stock when they come.</Empty>}</Load></>;
}

interface Line { key: number; itemId: string | null; name: string; hsn: string | null; unit: string; qty: string; price: string; gstBps: number }
let n = 0;
const blank = (): Line => ({ key: ++n, itemId: null, name: '', hsn: null, unit: 'pcs', qty: '', price: '', gstBps: 0 });
type Low = Pick<Item, 'id' | 'name' | 'unit' | 'hsn' | 'gstBps' | 'purchasePricePaise' | 'stockMilli'> & { onOrderMilli: number; suggestedMilli: number; lastSupplierId: string | null };
function NewOrder({ done }: { done: (id?: string) => void }) {
  const clientId = useClientId();
  const [party, setParty] = useState<Party | null>(null);
  const [orderDate, setDate] = useState(today()); const [expectedDate, setExpected] = useState(''); const [locationId, setPlace] = useState(''); const [notes, setNotes] = useState(''); const [lines, setLines] = useState([blank()]);
  const places = useGet<Place[]>('/locations');
  const low = useGet<Low[]>('/purchase-orders/reorder');
  const change = (key: number, p: Partial<Line>) => setLines((all) => all.map((l) => (l.key === key ? { ...l, ...p } : l)));
  const row = (i: Pick<Item, 'id' | 'name' | 'unit' | 'hsn' | 'gstBps' | 'purchasePricePaise'>) => ({ itemId: i.id, name: i.name, hsn: i.hsn, unit: i.unit, gstBps: i.gstBps, price: fromPaise(i.purchasePricePaise) });
  const want = (low.data ?? []).filter((i) => i.suggestedMilli > 0 && !lines.some((l) => l.itemId === i.id));
  // Items last bought from the chosen supplier come first.
  const mine = party ? want.filter((i) => i.lastSupplierId === party.id) : [];
  const add = (list: Low[]) => setLines([...lines.filter((l) => l.name), ...list.map((i) => ({ ...blank(), ...row(i), qty: String(i.suggestedMilli / 1000) }))]);
  const amount = (l: Line) => { const q = toMilli(l.qty), p = toPaise(l.price || '0'); return q && p !== null ? taxLine({ qtyMilli: q, pricePaise: p, discountPaise: 0, taxInclusive: false, gstBps: l.gstBps }, false).totalPaise : null; };
  const total = lines.reduce((s, l) => s + (amount(l) ?? 0), 0);
  const ok = party && lines.every((l) => l.name.trim() && amount(l) !== null);
  const [asking, setAsking] = useState<string | null>(null);
  const body = () => ({ clientId, partyId: party!.id, orderDate, expectedDate: expectedDate || undefined, locationId: locationId || undefined, notes, lines: lines.map((l) => ({ itemId: l.itemId, name: l.name, hsn: l.hsn, unit: l.unit, gstBps: l.gstBps, qtyMilli: toMilli(l.qty), pricePaise: toPaise(l.price || '0') })) });
  const save = useSave<void, PurchaseOrder>((_, call) => call('POST', '/purchase-orders', body()), { say: 'Order saved', then: (o) => done(o.id), refused: (e: ApiError) => e.code === 'APPROVAL' && (setAsking(e.message), true) });
  return <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (ok) save.mutate(); }}><Back onClick={() => done()}>Purchase orders</Back><PageHead title="New purchase order" />
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]"><div className="min-w-0 space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"><PartyPick type="SUPPLIER" label="Supplier" party={party} onPick={setParty} /><Field label="Order date"><DateInput required value={orderDate} onChange={(e) => setDate(e.target.value)} /></Field><Field label="Expected by"><DateInput min={orderDate} value={expectedDate} onChange={(e) => setExpected(e.target.value)} /></Field>{!!places.data?.length && <Field label="Deliver to"><Select value={locationId} onChange={(e) => setPlace(e.target.value)}><option value="">Shop</option>{places.data.map((p) => <option translate="no" key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>}</div>
      <div className="space-y-3">{lines.map((l, at) => <Panel key={l.key} aria-label={`Item ${at + 1}`} className="grid grid-cols-2 gap-3 p-4 md:grid-cols-[2fr_0.8fr_0.8fr_1fr_0.8fr]"><div className="col-span-2 md:col-span-1"><Field label="Item"><ItemPick required maxLength={160} sells={false} placeholder="Type, choose or scan" value={l.name} onText={(name) => change(l.key, { name, itemId: null })} onPick={(i) => change(l.key, row(i))} /></Field></div><Field label="Quantity"><Input required inputMode="decimal" value={l.qty} onChange={(e) => change(l.key, { qty: e.target.value })} /></Field><Field label="Unit"><Input required maxLength={12} list="units" value={l.unit} onChange={(e) => change(l.key, { unit: e.target.value })} /></Field><Field label="Price"><AmountInput required value={l.price} onChange={(e) => change(l.key, { price: e.target.value })} /></Field><Field label="GST"><Select value={l.gstBps} onChange={(e) => change(l.key, { gstBps: Number(e.target.value) })}>{[...new Set([...GST_RATES, l.gstBps])].map((r) => <option key={r} value={r}>{r / 100}%</option>)}</Select></Field>
        <div className="col-span-full flex justify-between"><b className="money">{rupees(amount(l) ?? 0)}</b>{lines.length > 1 && <button type="button" onClick={() => setLines(lines.filter((x) => x.key !== l.key))} className="cursor-pointer font-medium text-gave underline">Remove</button>}</div></Panel>)}</div>
      <datalist id="units">{UNITS.map((u) => <option key={u} value={u} />)}</datalist><Button tone="plain" onClick={() => setLines([...lines, blank()])}>Add another item</Button>
      <Field label="Note to supplier"><Input maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field></div>
      <aside className="h-fit space-y-6 xl:sticky xl:top-5"><div className="rounded-xl bg-paper p-5"><p className="flex items-baseline justify-between"><span className="font-semibold">Total</span><span className="figure text-3xl">{rupees(Math.round(total / 100) * 100)}</span></p><p className="mt-2 text-[15px] text-muted">An order does not change your khata or stock. Receiving the goods does.</p><Button type="submit" disabled={!ok} busy={save.isPending} className="mt-4 w-full">Save order</Button></div>
        {want.length > 0 && <section><div className="mb-1 flex items-center justify-between"><h2 className="font-semibold">Running low</h2><Button small tone="quiet" onClick={() => add(mine.length ? mine : want)}>{mine.length ? `Add ${mine.length} from ${party!.name.split(' ')[0]}` : 'Add all'}</Button></div><ul className="max-h-80 overflow-y-auto border-b border-line">{[...mine, ...want.filter((i) => !mine.includes(i))].map((i) => <li key={i.id} className="flex items-center justify-between gap-3 border-t border-line py-2"><span className="min-w-0"><span translate="no" className="block truncate font-medium">{i.name}</span><span className="text-sm text-muted">{qty(i.stockMilli)} {i.unit} left{i.onOrderMilli > 0 && `, ${qty(i.onOrderMilli)} on order`}</span></span><Button small tone="plain" onClick={() => add([i])}>Add {qty(i.suggestedMilli)}</Button></li>)}</ul></section>}</aside></div>
    {asking && <AskApproval kind="PURCHASE_ORDER" reason={asking} body={{ order: body() }} close={() => setAsking(null)} />}</form>;
}

function View({ id, back }: { id: string; back: () => void }) {
  const { base } = useShop();
  const toast = useToast();
  const q = useGet<PurchaseOrder>(`/purchase-orders/${id}`);
  const [open, setOpen] = useState<'receive' | 'cancel' | null>(null);
  const cancel = useSave<void>((_, call) => call('POST', `/purchase-orders/${id}/cancel`), { say: 'Order cancelled', then: () => setOpen(null) });
  const o = q.data;
  const waiting = o?.status === 'OPEN' || o?.status === 'PART';
  return <><Back onClick={back}>Purchase orders</Back><Load q={q}>{o && <div className="max-w-4xl"><PageHead title={o.number} note={<>{o.partyName}, {niceDay(o.orderDate)}</>}>{waiting && <Button onClick={() => setOpen('receive')}>Receive goods</Button>}<Button tone="plain" onClick={() => download(`${base}/purchase-orders/${id}/pdf`).catch((e) => toast(e.message, true))}>Download PDF</Button>{waiting && <Button tone="danger" onClick={() => setOpen('cancel')}>Cancel order</Button>}</PageHead>
    <Facts className="mb-6 max-w-md" rows={[['State', <Tag key="s" waits={STATE[o.status][1]}>{STATE[o.status][0]}</Tag>], ['Expected by', o.expectedDate && niceDay(o.expectedDate)], ['Deliver to', o.locationName], ['Supplier’s mobile', o.partyMobile], ['Note', o.notes], ['Order total', rupees(o.totalPaise)]]} />
    <div className="overflow-x-auto rounded-xl border border-line"><table className="w-full min-w-lg tabular-nums"><thead><tr className="bg-paper text-left text-sm text-muted">{['Item', 'Ordered', 'Received', 'Price'].map((h, i) => <th key={h} className={`px-4 py-2 font-medium ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead><tbody>{o.lines!.map((l) => <tr key={l.id} className="border-t border-line"><td translate="no" className="px-4 py-2.5 font-medium">{l.name}</td><td className="px-4 text-right">{qty(l.qtyMilli)} {l.unit}</td><td className="px-4 text-right font-semibold">{qty(l.receivedMilli)}</td><td className="px-4 text-right">{rupees(l.pricePaise)}</td></tr>)}</tbody></table></div>
    {!!o.bills!.length && <section className="mt-8 max-w-md"><h2 className="mb-1 font-semibold">Purchase bills</h2><ul className="border-b border-line">{o.bills!.map((b) => <li key={b.id} className="border-t border-line"><Link href={`/app/bills/view?id=${b.id}`} className="flex justify-between py-2.5 hover:underline"><span>{b.number}<span className="block text-sm text-muted">{niceDay(b.billDate)}{b.cancelledAt && ', cancelled'}</span></span><b className="money">{rupees(b.totalPaise)}</b></Link></li>)}</ul></section>}
    {open === 'receive' && <Dialog wide title="Receive goods" onClose={() => setOpen(null)}><Receive o={o} done={() => setOpen(null)} /></Dialog>}
    {open === 'cancel' && <Dialog title={`Cancel ${o.number}?`} onClose={() => setOpen(null)}><p className="mb-4">{o.status === 'PART' ? 'What already came stays in your stock. Nothing more is expected.' : 'Nothing more is expected from this order.'} Tell the supplier yourself.</p><div className="flex gap-2"><Button tone="gave" busy={cancel.isPending} onClick={() => cancel.mutate()}>Cancel order</Button><Button tone="plain" onClick={() => setOpen(null)}>Keep order</Button></div></Dialog>}</div>}</Load></>;
}
function Receive({ o, done }: { o: PurchaseOrder; done: () => void }) {
  const clientId = useClientId();
  const [rows, setRows] = useState(() => o.lines!.filter((l) => l.receivedMilli < l.qtyMilli).map((l) => ({ ...l, left: l.qtyMilli - l.receivedMilli, qty: String((l.qtyMilli - l.receivedMilli) / 1000), price: fromPaise(l.pricePaise), batchNo: '', expiryDate: '' })));
  const [billDate, setDate] = useState(today()); const [referenceNo, setRef] = useState(''); const [pay, setPay] = useState<'none' | 'CASH' | 'ONLINE'>('none');
  const change = (id: string, p: object) => setRows((r) => r.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const good = rows.map((r) => ({ r, q: toMilli(r.qty || '0'), p: toPaise(r.price || '0') }));
  const come = good.filter((g) => g.q);
  const ok = come.length > 0 && good.every((g) => g.q !== null && g.p !== null && g.q <= g.r.left);
  const total = Math.round(come.reduce((s, g) => s + taxLine({ qtyMilli: g.q!, pricePaise: g.p ?? 0, discountPaise: 0, taxInclusive: false, gstBps: g.r.gstBps }, false).totalPaise, 0) / 100) * 100;
  const save = useSave<void>((_, call) => call('POST', `/purchase-orders/${o.id}/receive`, { clientId, billDate, referenceNo, ...(pay === 'none' ? {} : { paidPaise: total, mode: pay }), lines: come.map((g) => ({ lineId: g.r.id, qtyMilli: g.q, pricePaise: g.p, ...(g.r.batchNo ? { batchNo: g.r.batchNo, expiryDate: g.r.expiryDate || undefined } : {}) })) }), { say: 'Goods received and purchase bill made', then: done });
  return <form className="space-y-5" onSubmit={(e: FormEvent) => { e.preventDefault(); if (ok) save.mutate(); }}><p className="text-muted">Write what really came. Put 0 for anything that did not. A purchase bill is made from this.</p>
    <ul className="border-b border-line">{rows.map((r) => <li key={r.id} className="border-t border-line py-3"><p translate="no" className="mb-2 font-medium">{r.name}<span className="ml-2 text-sm font-normal text-muted">{qty(r.left)} {r.unit} to come</span></p><div className="grid grid-cols-2 gap-3 sm:grid-cols-4"><Field label="Came" error={(toMilli(r.qty || '0') ?? 0) > r.left ? `At most ${qty(r.left)}` : null}><Input inputMode="decimal" value={r.qty} onChange={(e) => change(r.id, { qty: e.target.value })} /></Field><Field label="Price"><AmountInput value={r.price} onChange={(e) => change(r.id, { price: e.target.value })} /></Field>{r.trackBatches && !!toMilli(r.qty || '0') && <><Field label="Batch number"><Input required maxLength={40} value={r.batchNo} onChange={(e) => change(r.id, { batchNo: e.target.value })} /></Field><Field label="Expiry date"><DateInput value={r.expiryDate} onChange={(e) => change(r.id, { expiryDate: e.target.value })} /></Field></>}</div></li>)}</ul>
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2"><Field label="Bill date"><DateInput required value={billDate} onChange={(e) => setDate(e.target.value)} /></Field><Field label="Supplier’s bill number"><Input maxLength={40} value={referenceNo} onChange={(e) => setRef(e.target.value)} /></Field></div>
    <Choice label="Payment" value={pay} onChange={setPay} options={[['none', 'Pay later'], ['CASH', 'Paid cash'], ['ONLINE', 'Paid online']]} />
    <p className="flex items-baseline justify-between border-t-2 border-body pt-3"><span className="font-semibold">Bill total</span><span className="figure text-3xl">{rupees(total)}</span></p><Button type="submit" className="w-full" disabled={!ok} busy={save.isPending}>Receive and make bill</Button></form>;
}
