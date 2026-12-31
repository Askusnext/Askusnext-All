'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useDeferredValue, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import { niceDay, qty, rupees, toMilli } from '@/lib/format';
import { Icon } from '@/lib/icon';
import { ScanButton } from '@/lib/pick';
import { useGet, useSave, useShop } from '@/lib/shop';
import type { Place } from '@/lib/types';
import { Back, Button, Dialog, Empty, Field, Figures, Input, Load, PageHead, SearchInput, Select, Tabs, Tag, cx, useToast } from '@/lib/ui';

interface Count { id: string; locationId: string | null; locationName: string | null; status: 'OPEN' | 'DONE' | 'DROPPED'; createdAt: string; closedAt: string | null; byName: string | null; countedCount: number; differCount: number; worthPaise: number }
interface Row { id: string; name: string; unit: string; barcode: string | null; category: string | null; countedMilli: number | null; seenMilli: number | null; stockMilli: number; countedByName: string | null }
type Show = 'all' | 'left' | 'done' | 'differ';

export default function CountPage() {
  const id = useSearchParams().get('id');
  const router = useRouter();
  const { can } = useShop();
  if (!can('items')) return <Empty title="You cannot count stock in this shop">Ask the owner or a manager.</Empty>;
  return id ? <Counting key={id} id={id} back={() => router.push('/app/items/count')} /> : <Counts />;
}
function Counts() {
  const router = useRouter();
  const q = useGet<Count[]>('/stock-counts');
  const places = useGet<Place[]>('/locations');
  const [place, setPlace] = useState('');
  const start = useSave<void, Count>((_, call) => call('POST', '/stock-counts', { locationId: place || null }), { then: (c) => router.push(`/app/items/count?id=${c.id}`) });
  return <div className="max-w-3xl"><Back onClick={() => router.push('/app/items')}>Items and stock</Back><PageHead title="Count stock" note="Count what is really on the shelf. When you finish, the stock here is corrected." />
    <form className="mb-8 flex flex-wrap items-end gap-3 rounded-xl bg-paper p-4" onSubmit={(e: FormEvent) => { e.preventDefault(); start.mutate(); }}>
      {!!places.data?.length && <div className="w-full sm:w-56"><Field label="Where are you counting?"><Select value={place} onChange={(e) => setPlace(e.target.value)}><option value="">Shop</option>{places.data.map((p) => <option translate="no" key={p.id} value={p.id}>{p.name}</option>)}</Select></Field></div>}
      <Button type="submit" disabled={start.isPending}>Start counting</Button><p className="min-w-52 flex-1 self-center text-[15px] text-muted">You can keep selling while you count, and more than one person can count together.</p></form>
    <Load q={q}>{q.data?.length ? <ul className="border-b border-line">{q.data.map((c) => <li key={c.id} className="border-t border-line"><Link href={`/app/items/count?id=${c.id}`} className="flex items-center justify-between gap-4 py-3 hover:bg-paper/60"><span><span className="font-medium">{niceDay(c.createdAt)}, <span translate={c.locationName ? 'no' : undefined}>{c.locationName ?? 'Shop'}</span></span><span className="block text-sm text-muted">{c.countedCount} counted, {c.differCount} different{c.byName && <span translate="no">, {c.byName}</span>}</span></span>{c.status === 'OPEN' ? <Tag waits>Not finished</Tag> : <Worth paise={c.worthPaise} same={!c.differCount} />}</Link></li>)}</ul>
      : <Empty title="No counts yet">Many shops count once a month, or one shelf each week.</Empty>}</Load></div>;
}
/** More or less than the books said, at purchase price. Items without one can differ and still be worth nothing here. */
const Worth = ({ paise, same }: { paise: number; same: boolean }) => <span className="text-right"><b className="money block">{rupees(Math.abs(paise))}</b><span className="text-sm text-muted">{paise < 0 ? 'missing' : paise > 0 ? 'extra' : same && 'no difference'}</span></span>;

function Counting({ id, back }: { id: string; back: () => void }) {
  const { base } = useShop();
  const toast = useToast();
  const [show, setShow] = useState<Show>('all');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [picked, setPicked] = useState<Row | null>(null);
  const [asking, setAsking] = useState<'finish' | 'drop' | null>(null);
  const term = useDeferredValue(search.trim());
  const q = useGet<Count & { itemCount: number; rows: Row[] }>(`/stock-counts/${id}?${new URLSearchParams({ show, q: term, offset: String(offset) })}`);
  const finish = useSave<void, Count>((_, call) => call('POST', `/stock-counts/${id}/finish`), { say: 'Stock corrected', then: () => setAsking(null) });
  const drop = useSave<void>((_, call) => call('POST', `/stock-counts/${id}/drop`), { say: 'Count stopped. Nothing was changed.', then: back });
  const c = q.data, open = c?.status === 'OPEN';
  const code = async (value: string) => {
    try { const r = await api<{ rows: Row[] }>('GET', `${base}/stock-counts/${id}?${new URLSearchParams({ q: value })}`); const hit = r.rows.find((x) => x.barcode === value); if (hit) setPicked(hit); else toast(`No item has the barcode ${value}`, true); }
    catch (e) { toast((e as Error).message, true); }
  };
  return <div className="max-w-4xl"><Back onClick={back}>All counts</Back><Load q={q}>{c && <>
    <PageHead title={open ? 'Counting stock' : 'Stock count'} note={<>{niceDay(c.createdAt)}, <span translate={c.locationName ? 'no' : undefined}>{c.locationName ?? 'Shop'}</span></>}>{open && <><Button tone="plain" onClick={() => setAsking('drop')}>Stop</Button><Button disabled={!c.countedCount} onClick={() => setAsking('finish')}>Finish</Button></>}</PageHead>
    <Figures className="mb-5" rows={[['Counted', open ? `${c.countedCount} of ${c.itemCount}` : c.countedCount], ['Different', c.differCount], [c.worthPaise < 0 ? 'Missing, at purchase price' : 'Extra, at purchase price', rupees(Math.abs(c.worthPaise))]]} />
    {open && <Tabs label="Show" value={show} onChange={(s) => { setShow(s); setOffset(0); }} options={[['all', 'All'], ['left', 'Not counted'], ['done', 'Counted'], ['differ', 'Different']]} />}
    {open && <div className="my-4 flex gap-2"><SearchInput aria-label="Search items" placeholder="Name, barcode or shelf" value={search} onChange={(e) => { setSearch(e.target.value); setOffset(0); }} onKeyDown={(e) => { if (e.key === 'Enter' && search.trim()) { e.preventDefault(); if (c.rows.length === 1) setPicked(c.rows[0]); else void code(search.trim()); } }} className="min-w-0 flex-1 md:max-w-md" /><ScanButton onCode={code} /></div>}
    {c.rows.length ? <ul className="border-b border-line">{c.rows.map((r) => { const off = r.countedMilli === null ? 0 : r.countedMilli - r.seenMilli!; return <li key={r.id} className="border-t border-line"><button type="button" disabled={!open} onClick={() => setPicked(r)} className="flex w-full items-center justify-between gap-4 px-1 py-2.5 text-left enabled:cursor-pointer enabled:hover:bg-paper/60">
        <span className="min-w-0"><span translate="no" className="block truncate font-medium">{r.name}</span><span className="block text-sm text-muted">{r.countedMilli === null ? <>In the books: {qty(r.stockMilli)} {r.unit}</> : <>In the books: {qty(r.seenMilli!)} {r.unit}{r.countedByName && <span translate="no">, {r.countedByName}</span>}</>}</span></span>
        {r.countedMilli === null ? <span className="font-medium text-petrol">Count</span> : <span className="text-right"><b className="money block text-[17px]">{qty(r.countedMilli)} {r.unit}</b>{off !== 0 ? <span className="rounded-md bg-marigold-soft px-1.5 text-sm font-medium tabular-nums">{off > 0 ? '+' : '−'}{qty(Math.abs(off))}</span> : <span className="text-sm text-muted">Same</span>}</span>}</button></li>; })}</ul>
      : <Empty title={term ? 'No items match' : show === 'left' ? 'Everything is counted' : show === 'differ' ? 'No differences' : 'Nothing here yet'}>{show === 'left' && !term ? 'Press Finish to correct the stock.' : undefined}</Empty>}
    <div className="mt-3 flex gap-2">{offset > 0 && <Button small tone="plain" onClick={() => setOffset(offset - 100)}>Back</Button>}{c.rows.length === 100 && <Button small tone="plain" onClick={() => setOffset(offset + 100)}>Next</Button>}</div>
    {picked && <Dialog title={picked.name} onClose={() => setPicked(null)}><Enter key={picked.id} id={id} row={picked} done={() => setPicked(null)} /></Dialog>}
    {asking === 'finish' && <Dialog title="Finish this count?" onClose={() => setAsking(null)}><p className="mb-4">{c.differCount ? <>The stock of {c.differCount} {c.differCount === 1 ? 'item' : 'items'} is corrected to what you counted.</> : 'Everything you counted is the same as in the books.'}{c.countedCount < c.itemCount && <> {c.itemCount - c.countedCount} not counted stay as they are.</>}</p><div className="flex gap-2"><Button busy={finish.isPending} onClick={() => finish.mutate()}>Finish and correct</Button><Button tone="plain" onClick={() => setAsking(null)}>Keep counting</Button></div></Dialog>}
    {asking === 'drop' && <Dialog title="Stop this count?" onClose={() => setAsking(null)}><p className="mb-4">What you counted is thrown away and the stock stays as it is.</p><div className="flex gap-2"><Button tone="gave" busy={drop.isPending} onClick={() => drop.mutate()}>Stop counting</Button><Button tone="plain" onClick={() => setAsking(null)}>Keep counting</Button></div></Dialog>}
  </>}</Load></div>;
}
function Enter({ id, row, done }: { id: string; row: Row; done: () => void }) {
  const [text, setText] = useState(row.countedMilli === null ? '' : String(row.countedMilli / 1000));
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.select(), []);
  const n = toMilli(text);
  const save = useSave<number | null>((countedMilli, call) => call('PUT', `/stock-counts/${id}/items/${row.id}`, { countedMilli }), { then: done });
  const off = n === null ? 0 : n - row.stockMilli;
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (n !== null) save.mutate(n); }}>
    <Field label={`How many are there? (${row.unit})`} error={text && n === null ? 'Enter a number like 12 or 2.5' : null}><Input ref={box} autoFocus inputMode="decimal" autoComplete="off" className="!h-16 text-3xl font-bold tabular-nums" value={text} onChange={(e) => setText(e.target.value)} /></Field>
    <p className={cx('rounded-lg px-3 py-2 text-[15px]', off ? 'bg-marigold-soft' : 'bg-paper')}>In the books: {qty(row.stockMilli)} {row.unit}{n !== null && off !== 0 && <b className="font-semibold">{off > 0 ? `, ${qty(off)} extra` : `, ${qty(-off)} missing`}</b>}</p>
    <div className="flex gap-2"><Button type="submit" className="flex-1" disabled={n === null || save.isPending}><Icon name="check" />Save count</Button>{row.countedMilli !== null && <Button tone="plain" disabled={save.isPending} onClick={() => save.mutate(null)}>Not counted</Button>}</div></form>;
}
