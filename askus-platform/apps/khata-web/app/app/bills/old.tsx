'use client';
import Link from 'next/link';
import { useDeferredValue, useState } from 'react';
import { when } from '@/lib/bell';
import { niceDay, qty, rupees } from '@/lib/format';
import { useGet, useSave, useShop } from '@/lib/shop';
import { Button, Dialog, Empty, Facts, Load, SearchInput, btn } from '@/lib/ui';

interface Old { id: string; kind: 'SALE' | 'PURCHASE'; number: string; billDate: string; partyId: string | null; partyName: string; totalPaise: number; paidPaise: number; lines: { name: string; qtyMilli: number | null; pricePaise: number | null }[] }
interface LoadOf { id: string; createdAt: string; kind: 'SALE' | 'PURCHASE'; billCount: number; totalPaise: number }
/** Bills from the app used before. They are here to look things up and never change a balance, stock or a report. */
export function OldBills() {
  const { can } = useShop();
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<Old | null>(null);
  const [gone, setGone] = useState<LoadOf | null>(null);
  const term = useDeferredValue(search.trim());
  const q = useGet<{ rows: Old[]; loads: LoadOf[] }>(`/old-bills?${new URLSearchParams({ q: term, offset: String(offset) })}`);
  const drop = useSave<string>((id, call) => call('DELETE', `/old-bills/loads/${id}`), { say: 'Old bills taken out', then: () => setGone(null) });
  const bring = can('bills') && <Link href="/app/import?what=bills" className={btn('plain')}>Bring old bills from a file</Link>;
  return <div className="mt-4 max-w-4xl"><Load q={q}>{q.data && (q.data.loads.length ? <>
    <div className="mb-4 flex flex-wrap items-center gap-2"><SearchInput aria-label="Search old bills" placeholder="Bill number or name" value={search} onChange={(e) => { setSearch(e.target.value); setOffset(0); }} className="min-w-0 flex-1 basis-60 md:max-w-md" />{bring}</div>
    <p className="mb-3 text-[15px] text-muted">These came from another app. They do not count in balances, stock or reports.</p>
    {q.data.rows.length ? <ul className="border-b border-line">{q.data.rows.map((b) => <li key={b.id} className="border-t border-line"><button type="button" onClick={() => setOpen(b)} className="flex w-full cursor-pointer items-center justify-between gap-4 px-1 py-2.5 text-left hover:bg-paper/60"><span className="min-w-0"><span translate="no" className="block truncate font-medium">{b.partyName}</span><span className="block text-sm text-muted">{b.kind === 'SALE' ? 'Sale' : 'Purchase'} <span translate="no">{b.number}</span>, {niceDay(b.billDate)}</span></span><span className="text-right"><b className="money block text-[17px]">{rupees(b.totalPaise)}</b><span className="text-sm text-muted">{b.paidPaise < b.totalPaise ? `${rupees(b.totalPaise - b.paidPaise)} left` : 'Paid'}</span></span></button></li>)}</ul> : <Empty title="No old bills match" />}
    <div className="mt-3 flex gap-2">{offset > 0 && <Button small tone="plain" onClick={() => setOffset(offset - 50)}>Newer</Button>}{q.data.rows.length === 50 && <Button small tone="plain" onClick={() => setOffset(offset + 50)}>Older</Button>}</div>
    {can('bills') && <section className="mt-8"><h2 className="mb-1 font-semibold">Files you brought in</h2><ul className="border-b border-line">{q.data.loads.map((l) => <li key={l.id} className="flex items-center justify-between gap-4 border-t border-line py-2.5"><span>{l.billCount} {l.kind === 'SALE' ? 'sale bills' : 'purchase bills'}<span className="block text-sm text-muted">{when(l.createdAt)}, {rupees(l.totalPaise)}</span></span><Button small tone="danger" onClick={() => setGone(l)}>Take out</Button></li>)}</ul></section>}
  </> : <Empty title="No old bills" action={bring}>Bring the bills of your earlier app here, to look them up when a customer asks.</Empty>)}</Load>
    {open && <Dialog side title={open.number} onClose={() => setOpen(null)}><p className="figure text-[42px]">{rupees(open.totalPaise)}</p><Facts className="my-4" rows={[['Name', open.partyId ? <Link key="n" translate="no" className="text-petrol underline" href={`/app/khata?id=${open.partyId}`}>{open.partyName}</Link> : <span key="n" translate="no">{open.partyName}</span>], ['Date', niceDay(open.billDate)], ['Paid', rupees(open.paidPaise)], ['Left to pay', open.totalPaise > open.paidPaise && rupees(open.totalPaise - open.paidPaise)]]} />
      {open.lines.length > 0 && <ul>{open.lines.map((l, i) => <li key={i} className="flex justify-between gap-3 border-t border-line py-2"><span translate="no">{l.name}</span><span className="text-muted tabular-nums">{l.qtyMilli !== null && qty(l.qtyMilli)}{l.pricePaise !== null && ` × ${rupees(l.pricePaise)}`}</span></li>)}</ul>}</Dialog>}
    {gone && <Dialog title="Take out these old bills?" onClose={() => setGone(null)}><p className="mb-4">{gone.billCount} old bills from this file are removed. You can bring the file in again. Balances and stock do not change.</p><div className="flex gap-2"><Button tone="gave" busy={drop.isPending} onClick={() => drop.mutate(gone.id)}>Take out</Button><Button tone="plain" onClick={() => setGone(null)}>Keep them</Button></div></Dialog>}
  </div>;
}
