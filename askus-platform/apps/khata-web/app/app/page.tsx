'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { type ReactNode, useEffect, useState } from 'react';
import { type Day, FlowChart } from '@/lib/flow-chart';
import { niceDay, qty, rupees, shiftDay, today } from '@/lib/format';
import { Icon, type IconName } from '@/lib/icon';
import { useGet, useSave, useShop } from '@/lib/shop';
import type { Entry, Item, Party } from '@/lib/types';
import { Button, Dialog, Figures, Load, PageHead, Range, Select, btn, cx } from '@/lib/ui';

interface Dash { getPaise: number; givePaise: number; cashInHandPaise: number; onlineBalancePaise: number; todayInPaise: number; todayOutPaise: number; salesTodayPaise: number; salesMonthPaise: number; days: Day[]; recent: (Entry & { partyId: string; partyName: string })[]; top?: Party[]; due: Party[]; lowStock: Item[]; attention: { followUpCount: number; reminderCount: number; orderCount: number; approvalCount: number; expiringCount: number; toPayCount: number; paymentCheckCount: number }; cards: Card[]; period: { from: string; to: string; step: 'day' | 'week' | 'month'; salesPaise: number; inPaise: number; outPaise: number; expensePaise: number; billCount: number } }
type Card = 'figures' | 'chart' | 'due' | 'low' | 'top' | 'recent';
const CARDS: [Card, string, string][] = [['figures', 'Sales and cash', 'Today, this month, cash in hand and online balance'], ['chart', 'Sales, money and khata chart', 'For the dates you choose'], ['recent', 'Latest entries', 'The last 8 in the khata'], ['due', 'Payment due', 'Customers who crossed their due date'], ['low', 'Low stock', 'Items to order again'], ['top', 'Who owes the most', 'The 5 largest balances']];

/** The shop's position as a khata page: what is owed to you on one side of the line, what you owe on the other. */
function Position({ get, give }: { get: number; give: number }) {
  const most = Math.max(get, give, 1);
  const side = (label: string, paise: number, href: string, left: boolean) => (
    <Link href={href} className={cx('group min-w-0 py-1', left ? 'pr-4 text-right sm:pr-7' : 'pl-4 sm:pl-7')}>
      <span className="font-medium text-muted group-hover:text-body group-hover:underline">{label}</span>
      <span className={cx('figure mt-2 block text-[clamp(1.75rem,5.2vw,3.5rem)]', left ? 'text-gave' : 'text-got')}>{rupees(paise)}</span>
      <span aria-hidden className={cx('mt-4 flex h-2.5', left ? '-mr-4 justify-end sm:-mr-7' : '-ml-4 sm:-ml-7')}><span className={cx('h-full', left ? 'rounded-l bg-gave' : 'rounded-r bg-got')} style={{ width: `${(paise / most) * 100}%` }} /></span>
    </Link>
  );
  return <section aria-label="What is owed" className="relative grid grid-cols-2 pb-3"><span aria-hidden className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 rounded bg-body" />{side("You'll get", get, '/app/khata?filter=get', true)}{side("You'll give", give, '/app/khata?filter=give', false)}</section>;
}
const Side = ({ title, empty, rows }: { title: string; empty: string; rows: ReactNode[] }) => <section><h2 className="mb-1 font-semibold">{title}</h2>{rows.length ? <ul>{rows}</ul> : <p className="text-[15px] text-muted">{empty}</p>}</section>;
const row = 'flex items-center justify-between gap-3 border-t border-line py-2.5 text-[15px] hover:underline decoration-muted/50 underline-offset-3';

function Start() {
  const steps: [IconName, string, string, string][] = [['khata', 'Add a customer', 'Start with someone who owes you money. Their old balance can be added too.', '/app/khata?add=1'], ['box', 'Add what you sell', 'Prices and stock then fill in by themselves on bills.', '/app/items'], ['bill', 'Make a bill', 'The khata, stock and cashbook change with it.', '/app/bills/new']];
  return <section className="mb-10"><h2 className="text-lg font-semibold">Set up your khata</h2><ul className="mt-3 divide-y divide-line border-y border-line">{steps.map(([icon, t, body, href]) => <li key={href}><Link href={href} className="flex items-center gap-4 py-4 hover:bg-paper"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-petrol-soft text-petrol"><Icon name={icon} className="size-6" /></span><span className="flex-1"><b className="block font-semibold">{t}</b><span className="text-muted">{body}</span></span><Icon name="right" className="text-muted" /></Link></li>)}</ul></section>;
}

type Span = '14' | 'month' | 'last' | 'year' | 'own';
/** The first and last day of what is chosen. The business year starts in April. */
function spanOf(span: Span, own: { from: string; to: string }) {
  const t = today(), y = Number(t.slice(0, 4)), first = `${t.slice(0, 7)}-01`;
  if (span === 'month') return { from: first, to: t };
  if (span === 'last') { const to = shiftDay(first, -1); return { from: `${to.slice(0, 7)}-01`, to }; }
  if (span === 'year') return { from: `${t.slice(5, 7) < '04' ? y - 1 : y}-04-01`, to: t };
  return span === 'own' ? own : { from: shiftDay(t, -13), to: t };
}
/** Which parts of Home show, and in what order. Kept for each person. */
function Choose({ cards, close }: { cards: Card[]; close: () => void }) {
  const [rows, setRows] = useState(() => [...cards, ...CARDS.map(([k]) => k).filter((k) => !cards.includes(k))].map((k) => ({ k, on: cards.includes(k) })));
  const move = (i: number, by: number) => setRows((r) => { const n = [...r]; [n[i], n[i + by]] = [n[i + by], n[i]]; return n; });
  const save = useSave<void>((_, call) => call('PUT', '/home', { cards: rows.filter((r) => r.on).map((r) => r.k) }), { say: 'Home saved', then: close });
  return <Dialog title="Choose what shows on Home" onClose={close}><ul className="mb-5 border-b border-line">{rows.map((r, i) => { const [, name, note] = CARDS.find(([k]) => k === r.k)!; return <li key={r.k} className="flex items-center gap-2 border-t border-line py-2.5"><label className="flex min-w-0 flex-1 cursor-pointer items-start gap-3"><input type="checkbox" checked={r.on} onChange={(e) => setRows(rows.map((x) => (x.k === r.k ? { ...x, on: e.target.checked } : x)))} className="mt-0.5 size-5 shrink-0 accent-petrol" /><span><span className="font-medium">{name}</span><span className="block text-sm text-muted">{note}</span></span></label><Button small tone="plain" className="!px-2" aria-label={`Move ${name} up`} disabled={!i} onClick={() => move(i, -1)}><Icon name="up" /></Button><Button small tone="plain" className="!px-2" aria-label={`Move ${name} down`} disabled={i === rows.length - 1} onClick={() => move(i, 1)}><Icon name="down" /></Button></li>; })}</ul><Button className="w-full" disabled={!rows.some((r) => r.on)} busy={save.isPending} onClick={() => save.mutate()}>Save</Button><p className="mt-3 text-sm text-muted">What you will get and give, and things waiting for you, always show at the top. Only your own Home changes.</p></Dialog>;
}

export default function Home() {
  const { can } = useShop();
  const router = useRouter();
  const manager = can('reports');
  useEffect(() => { if (!manager) router.replace('/app/khata'); }, [manager, router]);
  const [span, setSpan] = useState<Span>('14'); const [own, setOwn] = useState(spanOf('14', { from: '', to: '' })); const [choosing, setChoosing] = useState(false);
  const r = spanOf(span, own);
  const q = useGet<Dash>(manager && r.from && r.to && r.from <= r.to ? `/dashboard?${new URLSearchParams(r)}` : null);
  const d = q.data;
  const top = d?.top ?? [];
  const a = d?.attention;
  const todo = a ? ([[a.approvalCount, 'request to approve', 'requests to approve', '/app/approvals'], [a.orderCount, 'new online order', 'new online orders', '/app/online'], [a.reminderCount, 'reminder ready to send', 'reminders ready to send', '/app/reminders'], [a.followUpCount, 'follow-up for today', 'follow-ups for today', '/app/reminders?tab=follow'], [a.expiringCount, 'batch expires within 30 days', 'batches expire within 30 days', '/app/reports?r=expiry'], [a.toPayCount, 'payment to make', 'payments to make', '/app/upcoming'], [a.paymentCheckCount, 'payment to check', 'payments to check', '/app/payment-links']] as [number, string, string, string][]).filter(([n]) => n > 0) : [];
  const part = (k: Card): ReactNode => { if (!d) return null; const p = d.period; switch (k) {
    case 'chart': return <section key={k}><div className="mb-5 flex flex-wrap items-center gap-3"><Select aria-label="Period" value={span} onChange={(e) => { const s = e.target.value as Span; if (s === 'own') setOwn(r); setSpan(s); }} className="!w-48 font-medium"><option value="14">Last 14 days</option><option value="month">This month</option><option value="last">Last month</option><option value="year">This business year</option><option value="own">Choose dates</option></Select>{span === 'own' && <Range from={own.from} to={own.to} set={(from, to) => setOwn({ from, to })} />}</div>
      <dl className="mb-6 flex flex-wrap gap-x-9 gap-y-3">{([['Sales', p.salesPaise], ['Money in', p.inPaise], ['Money out', p.outPaise], ['Expenses', p.expensePaise]] as const).map(([l, v]) => <div key={l}><dt className="text-[15px] text-muted">{l}</dt><dd className="figure mt-1 text-2xl">{rupees(v)}</dd></div>)}</dl><FlowChart key={p.from + p.to} days={d.days} step={p.step} /></section>;
    case 'recent': return <section key={k}><div className="mb-1 flex items-baseline justify-between"><h2 className="font-semibold">Latest entries</h2><Link href="/app/khata" className="text-[15px] font-medium text-petrol hover:underline">Open khata</Link></div>
            {d.recent.length ? <table className="w-full table-fixed text-[15px]"><thead className="sr-only"><tr><th>Name</th><th>You gave</th><th>You got</th></tr></thead><tbody>{d.recent.map((e) => <tr key={e.id} className="border-t border-line hover:bg-paper"><td className="py-2.5 pr-3"><Link href={`/app/khata?id=${e.partyId}`} className="block"><span translate="no" className="block truncate font-medium">{e.partyName}</span><span className="block truncate text-sm text-muted">{[niceDay(e.entryDate, { day: 'numeric', month: 'short' }), e.note].filter(Boolean).join(', ')}</span></Link></td><td className="money w-[24%] border-r-2 border-body/80 pr-3 text-right text-gave">{e.kind === 'GAVE' && rupees(e.amountPaise)}</td><td className="money w-[24%] pr-1 text-right text-got">{e.kind === 'GOT' && rupees(e.amountPaise)}</td></tr>)}</tbody></table> : <p className="text-muted">Entries you add will show here.</p>}</section>;
    case 'due': return <Side key={k} title="Payment due" empty="Nobody has crossed their due date." rows={d.due.map((p) => <li key={p.id}><Link href={`/app/khata?id=${p.id}`} className={row}><span className="min-w-0"><span translate="no" className="block truncate font-medium">{p.name}</span><span className="text-sm text-muted">Due {niceDay(p.dueDate, { day: 'numeric', month: 'short' })}</span></span><span className="money text-gave">{rupees(p.balancePaise)}</span></Link></li>)} />;
    case 'low': return <Side key={k} title="Low stock" empty="Every item is above its low stock level." rows={d.lowStock.map((i) => <li key={i.id}><Link href={`/app/items?id=${i.id}`} className={row}><span translate="no" className="truncate font-medium">{i.name}</span><span className="money">{qty(i.stockMilli)} {i.unit}</span></Link></li>)} />;
    case 'top': return top.length > 0 && <Side key={k} title="Who owes the most" empty="" rows={top.map((p) => <li key={p.id}><Link href={`/app/khata?id=${p.id}`} className="block py-1.5 text-[15px] hover:underline"><span className="flex justify-between gap-3"><span translate="no" className="truncate font-medium">{p.name}</span><span className="money">{rupees(p.balancePaise)}</span></span><span aria-hidden className="mt-1 block h-1.5 rounded-r bg-gave" style={{ width: `${(p.balancePaise / top[0].balancePaise) * 100}%` }} /></Link></li>)} />;
    default: return null;
  } };
  const wide = d?.cards.filter((k) => k === 'chart' || k === 'recent') ?? [], side = d?.cards.filter((k) => k === 'due' || k === 'low' || (k === 'top' && top.length > 0)) ?? [];
  return <>
    <PageHead title="Home" note={niceDay(today(), { weekday: 'long', day: 'numeric', month: 'long' })}><Link href="/app/khata?add=1" className={btn('plain')}>Add customer</Link><Link href="/app/bills/new" className={btn('ink')}><Icon name="plus" />New bill</Link></PageHead>
    <Load q={q}>{d && <>
      {!d.recent.length && <Start />}
      {todo.length > 0 && <ul aria-label="To do" className="mb-7 flex flex-wrap gap-2">{todo.map(([n, one, many, href]) => <li key={href}><Link href={href} className="flex items-center gap-2 rounded-lg bg-marigold-soft py-2 pr-2.5 pl-3 font-medium hover:underline"><i aria-hidden className="size-2 rounded-full bg-marigold" />{n} {n === 1 ? one : many}<Icon name="right" className="size-4 text-muted" /></Link></li>)}</ul>}
      <Position get={d.getPaise} give={d.givePaise} />
      {d.cards.includes('figures') && <Figures className="mt-8" rows={[['Sales today', rupees(d.salesTodayPaise)], ['Sales this month', rupees(d.salesMonthPaise)], ['Cash in hand', rupees(d.cashInHandPaise)], ['Online balance', rupees(d.onlineBalancePaise)]]} />}
      {(wide.length > 0 || side.length > 0) && <div className={cx('mt-9 grid grid-cols-1 gap-x-10 gap-y-9', wide.length > 0 && side.length > 0 && 'xl:grid-cols-[minmax(0,1fr)_320px]')}>
        {wide.length > 0 && <div className="min-w-0 space-y-9">{wide.map(part)}</div>}
        {side.length > 0 && <aside aria-label="Needs attention" className="h-fit space-y-6 rounded-xl bg-paper p-5">{side.map(part)}</aside>}
      </div>}
      <p className="mt-10"><Button tone="quiet" small className="-ml-3.5" onClick={() => setChoosing(true)}><Icon name="settings" />Choose what shows on Home</Button></p>
      {choosing && <Choose cards={d.cards} close={() => setChoosing(false)} />}
    </>}</Load>
  </>;
}
