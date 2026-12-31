'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useDeferredValue, useState } from 'react';
import { niceDay, rupees } from '@/lib/format';
import { Icon } from '@/lib/icon';
import { useGet, useSave, useShop } from '@/lib/shop';
import { BILL_LABEL, type Bill, type BillType } from '@/lib/types';
import { Button, Empty, Load, PageHead, SearchInput, Select, Tabs, btn, cx } from '@/lib/ui';
import { MonthlyBills } from './monthly';
import { OldBills } from './old';

const billState = (b: Bill) => b.cancelledAt ? ['Cancelled', 'bg-paper text-muted'] : b.type === 'ESTIMATE' ? ['Estimate', 'bg-paper text-muted'] : b.paidPaise === b.totalPaise ? ['Paid', 'bg-got-soft text-got'] : [`${rupees(b.totalPaise - b.paidPaise)} left`, 'bg-marigold-soft text-body'];

export default function Bills() {
  const params = useSearchParams();
  const { can } = useShop();
  const [type, setType] = useState<BillType | 'ALL' | 'DRAFTS' | 'REPEAT' | 'OLD'>(({ drafts: 'DRAFTS', REPEAT: 'REPEAT', old: 'OLD' } as const)[params.get('tab') ?? ''] ?? 'ALL');
  const [status, setStatus] = useState(params.get('status') ?? 'all');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const term = useDeferredValue(search);
  const aside = type === 'DRAFTS' || type === 'REPEAT' || type === 'OLD';
  const q = useGet<{ billCount: number; totalPaise: number; unpaidPaise: number; rows: Bill[] }>(aside ? null : `/bills?${new URLSearchParams({ status, q: term, offset: String(offset), ...(type !== 'ALL' ? { type } : {}) })}`);
  const reset = <T,>(set: (v: T) => void) => (v: T) => { set(v); setOffset(0); };
  return <>
    <PageHead title="Bills"><Link href="/app/bills/new?type=PURCHASE" className={btn('plain')}>New purchase</Link><Link href="/app/bills/new" className={btn('ink')}><Icon name="plus" />New sale bill</Link></PageHead>
    <Tabs label="Bill type" value={type} onChange={reset(setType)} options={[['ALL', 'All'], ['SALE', 'Sales'], ['PURCHASE', 'Purchases'], ['SALE_RETURN', 'Sale returns'], ['PURCHASE_RETURN', 'Purchase returns'], ['ESTIMATE', 'Estimates'], ['DRAFTS', 'Drafts'], ...(can('bills') ? [['REPEAT', 'Monthly'] as [typeof type, string]] : []), ['OLD', 'Old bills']]} />
    {type === 'DRAFTS' ? <Drafts /> : type === 'REPEAT' ? <MonthlyBills /> : type === 'OLD' ? <OldBills /> : <>
    <div className="my-4 flex flex-wrap items-center gap-2"><SearchInput aria-label="Search bills" placeholder="Search bill number or name" value={search} onChange={(e) => reset(setSearch)(e.target.value)} className="min-w-0 flex-1 md:max-w-md" /><Select aria-label="Payment" value={status} onChange={(e) => reset(setStatus)(e.target.value)} className="!w-36"><option value="all">All bills</option><option value="unpaid">Not paid</option><option value="paid">Paid</option><option value="cancelled">Cancelled</option></Select>{q.data && q.data.billCount > 0 && <p className="flex w-full gap-6 text-[15px] md:ml-auto md:w-auto"><span className="text-muted">Total <b className="money text-body">{rupees(q.data.totalPaise)}</b></span><span className="text-muted">Not paid <b className="money text-body">{rupees(q.data.unpaidPaise)}</b></span></p>}</div>
    <Load q={q}>{q.data && (q.data.rows.length ? <>
      <table className="hidden w-full md:table"><thead><tr className="text-left text-sm text-muted">{['Bill', 'Name', 'Date', 'Status', 'Amount'].map((h) => <th key={h} className={cx('px-2 pb-2 font-medium', h === 'Amount' && 'text-right')}>{h}</th>)}</tr></thead><tbody>{q.data.rows.map((b) => { const [word, look] = billState(b); return <tr key={b.id} className="relative border-t border-line hover:bg-paper/60"><td className="px-2 py-3"><Link href={`/app/bills/view?id=${b.id}`} className="font-medium after:absolute after:inset-0">{b.number}</Link><span className="block text-sm text-muted">{BILL_LABEL[b.type]}</span></td><td translate="no" className="max-w-64 truncate px-2 font-medium">{b.partyName}</td><td className="px-2 whitespace-nowrap text-muted">{niceDay(b.billDate)}</td><td className="px-2"><span className={cx('rounded-md px-2 py-1 text-sm font-medium whitespace-nowrap tabular-nums', look)}>{word}</span></td><td className={cx('money px-2 text-right text-[17px]', b.cancelledAt && 'text-muted line-through')}>{rupees(b.totalPaise)}</td></tr>; })}</tbody></table>
      <ul className="md:hidden">{q.data.rows.map((b) => { const [word, color] = billState(b); return <li key={b.id}><Link href={`/app/bills/view?id=${b.id}`} className="flex items-center gap-4 border-t border-line py-3"><span className="min-w-0 flex-1"><span translate="no" className="block truncate font-medium">{b.partyName}</span><span className="block text-sm text-muted">{BILL_LABEL[b.type]} {b.number}, {niceDay(b.billDate)}</span></span><span className="text-right"><span className={cx('money block text-[17px]', b.cancelledAt && 'text-muted line-through')}>{rupees(b.totalPaise)}</span><span className={cx('rounded-md px-1.5 py-0.5 text-sm font-medium', color)}>{word}</span></span></Link></li>; })}</ul>
      <div className="mt-3 flex items-center justify-between"><p className="text-muted">{q.data.billCount} {q.data.billCount === 1 ? 'bill' : 'bills'}</p><div className="flex gap-2">{offset > 0 && <Button small tone="plain" onClick={() => setOffset(offset - 50)}>Newer</Button>}{q.data.rows.length === 50 && <Button small tone="plain" onClick={() => setOffset(offset + 50)}>Older</Button>}</div></div></>
      : search || status !== 'all' || type !== 'ALL' ? <Empty title="No bills match">Try another search or filter.</Empty>
      : <Empty title="No bills yet" action={<Link href="/app/bills/new" className={btn('ink')}>New sale bill</Link>}>Make a bill and the customer’s khata, your stock and the cashbook are updated with it.</Empty>)}</Load></>}
  </>;
}
function Drafts() {
  const q = useGet<{ id: string; type: BillType; title: string; totalPaise: number; updatedAt: string; byName: string | null }[]>('/drafts');
  const drop = useSave<string>((id, call) => call('DELETE', `/drafts/${id}`), { say: 'Draft deleted' });
  return <div className="mt-4"><Load q={q}>{q.data?.length ? <ul className="border-b border-line">{q.data.map((d) => <li key={d.id} className="flex items-center gap-4 border-t border-line"><Link href={`/app/bills/new?draft=${d.id}`} className="flex min-w-0 flex-1 items-center justify-between gap-4 py-3 hover:underline"><span className="min-w-0"><span className="block truncate font-medium">{d.title}</span><span className="block text-sm text-muted">{BILL_LABEL[d.type]}, {niceDay(d.updatedAt)}{d.byName && `, ${d.byName}`}</span></span><b className="money text-[17px]">{rupees(d.totalPaise)}</b></Link><Button small tone="danger" disabled={drop.isPending} onClick={() => drop.mutate(d.id)}>Delete</Button></li>)}</ul>
    : <Empty title="No drafts">Start a bill and choose Save as draft to finish it later. A draft does not touch the khata, stock or cashbook.</Empty>}</Load></div>;
}
