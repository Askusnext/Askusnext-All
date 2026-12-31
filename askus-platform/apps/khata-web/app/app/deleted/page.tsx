'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useDeferredValue, useState } from 'react';
import { when } from '@/lib/bell';
import { niceDay, rupees } from '@/lib/format';
import { useGet, useSave, useShop } from '@/lib/shop';
import { Button, Empty, Load, PageHead, SearchInput, Tabs, cx } from '@/lib/ui';

interface Gone { id: string; amountPaise: number; entryDate: string; note: string | null; mode: 'CASH' | 'ONLINE' | null; voidedAt: string; byName: string | null; kind?: 'GAVE' | 'GOT'; partyId?: string; partyName?: string; archived?: boolean; direction?: 'IN' | 'OUT'; category?: string | null }
type Tab = 'entries' | 'cash';
/** What was deleted, by whom, and a way back. */
export default function Deleted() {
  const { can } = useShop();
  const asked = useSearchParams().get('tab');
  const tabs: [Tab, string][] = [...(can('entries') ? [['entries', 'Khata'] as [Tab, string]] : []), ...(can('money') ? [['cash', 'Cashbook'] as [Tab, string]] : [])];
  const [tab, setTab] = useState<Tab>(asked === 'cash' && can('money') ? 'cash' : tabs[0]?.[0] ?? 'entries');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const term = useDeferredValue(search);
  const q = useGet<Gone[]>(tabs.length ? `/deleted/${tab}?${new URLSearchParams({ q: term, offset: String(offset) })}` : null);
  const back = useSave<string>((id, call) => call('POST', `/deleted/${tab}/${id}/restore`), { say: 'Brought back' });
  if (!tabs.length) return <><PageHead title="Deleted entries" /><Empty title="You cannot see deleted entries">Ask the owner or a manager.</Empty></>;
  return <div className="max-w-4xl"><PageHead title="Deleted entries" note="Nothing here counts in balances or cash until you bring it back." />
    <Tabs label="Where it was" value={tab} onChange={(t) => { setTab(t); setOffset(0); }} options={tabs} />
    <SearchInput aria-label="Search deleted entries" placeholder={tab === 'entries' ? 'Name or details' : 'Category or details'} value={search} onChange={(e) => { setSearch(e.target.value); setOffset(0); }} className="my-4 md:max-w-md" />
    <Load q={q}>{q.data?.length ? <ul className="border-b border-line">{q.data.map((e) => { const out = e.kind === 'GAVE' || e.direction === 'OUT'; return <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line py-3">
        <span className="min-w-0 flex-1 basis-56"><span translate="no" className="block truncate font-medium">{e.partyId ? <Link translate="no" href={`/app/khata?id=${e.partyId}`} className="hover:underline">{e.partyName}</Link> : e.category || e.note || (out ? 'Money out' : 'Money in')}</span>
          <span className="block text-sm text-muted">{niceDay(e.entryDate)}{(e.partyId || e.category) && e.note ? <span translate="no">, {e.note}</span> : ''}</span><span className="block text-sm text-muted">Deleted {when(e.voidedAt)}{e.byName && <span translate="no">, {e.byName}</span>}</span></span>
        <span className="text-right"><b className={cx('money block text-[17px]', out ? 'text-gave' : 'text-got')}>{rupees(e.amountPaise)}</b><span className="text-sm text-muted">{e.partyId ? (out ? 'You gave' : 'You got') : out ? 'Money out' : 'Money in'}</span></span>
        <Button small tone="plain" disabled={back.isPending || e.archived} title={e.archived ? 'Restore the contact first' : undefined} onClick={() => back.mutate(e.id)}>Bring back</Button></li>; })}</ul>
      : term ? <Empty title="Nothing deleted matches">Try another name or word.</Empty> : <Empty title="Nothing was deleted">When someone deletes an entry, it shows here with their name, and you can bring it back.</Empty>}</Load>
    <div className="mt-3 flex gap-2">{offset > 0 && <Button small tone="plain" onClick={() => setOffset(offset - 50)}>Newer</Button>}{q.data?.length === 50 && <Button small tone="plain" onClick={() => setOffset(offset + 50)}>Older</Button>}</div>
    <p className="mt-8 text-[15px] text-muted">Bills are never deleted, only cancelled: see them under <Link href="/app/bills?status=cancelled" className="font-medium text-petrol underline">cancelled bills</Link>. Contacts and items you removed are under Archived in <Link href="/app/khata?filter=archived" className="font-medium text-petrol underline">Khata</Link> and <Link href="/app/items?tab=archived" className="font-medium text-petrol underline">Items</Link>.</p>
  </div>;
}
