'use client';
import { useRouter } from 'next/navigation';
import { type KeyboardEvent, useDeferredValue, useEffect, useRef, useState } from 'react';
import { niceDay, qty, rupees } from './format';
import { Icon, type IconName } from './icon';
import { useGet, useShop } from './shop';
import { BILL_LABEL, type Bill, type Item, type PartyList, type Permission } from './types';
import { Balance, cx } from './ui';

interface Hit { icon: IconName; title: string; note?: string; end?: React.ReactNode; href: string }
const GO: [IconName, string, string, Permission | null][] = [
  ['plus', 'New sale bill', '/app/bills/new', null], ['plus', 'New purchase bill', '/app/bills/new?type=PURCHASE', null], ['plus', 'New estimate', '/app/bills/new?type=ESTIMATE', null], ['camera', 'Read a supplier’s bill from a photo', '/app/bills/new?type=PURCHASE&read=1', null],
  ['phone', 'Language', '/app/settings?tab=account', null], ['till', 'Counter: scan and bill', '/app/counter', null], ['card', 'Business card', '/app/card', null], ['bin', 'Deleted entries', '/app/deleted', 'entries'], ['check', 'Count stock', '/app/items/count', 'items'], ['repeat', 'Monthly bills', '/app/bills?tab=REPEAT', 'bills'],
  ['file', 'GST return file (GSTR-1)', '/app/reports?r=gst-return', 'reports'], ['file', 'Files for Tally', '/app/reports?r=tally', 'reports'], ['down', 'Bring items, customers or old bills from a file', '/app/import', null], ['file', 'Old bills', '/app/bills?tab=old', null],
  ['home', 'Home', '/app', 'reports'], ['khata', 'Khata', '/app/khata', null], ['bill', 'Bills', '/app/bills', null], ['box', 'Items and stock', '/app/items', null], ['cash', 'Cashbook', '/app/cash', 'money'],
  ['expense', 'Expenses', '/app/expenses', 'money'], ['staff', 'Staff', '/app/staff', 'staff'], ['report', 'Reports', '/app/reports', 'reports'], ['settings', 'Settings', '/app/settings', null],
  ['truck', 'Purchase orders', '/app/orders', 'orders'], ['cart', 'Online shop', '/app/online', 'orders'], ['clock', 'Daily closing', '/app/closing', 'money'], ['trend', 'Insights', '/app/insights', 'reports'], ['bell', 'Reminders and follow-ups', '/app/reminders', null], ['tag', 'Price lists', '/app/items/prices', 'items'], ['check', 'Approvals', '/app/approvals', null], ['tag', 'Coupons', '/app/settings?tab=coupons', 'shop'], ['help', 'Help and support', '/app/help', null], ['box', 'Stock places and transfers', '/app/items/places', 'items'],
];
/** Ctrl+K: finds a customer, supplier, bill, item or page from anywhere. */
export function Finder({ close }: { close: () => void }) {
  const { can } = useShop();
  const router = useRouter();
  const box = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState('');
  const [at, setAt] = useState(0);
  const term = useDeferredValue(text.trim());
  const parties = useGet<PartyList>(term ? `/parties?${new URLSearchParams({ q: term, limit: '5' })}` : null);
  const bills = useGet<{ rows: Bill[] }>(term ? `/bills?${new URLSearchParams({ q: term })}` : null);
  const items = useGet<Item[]>(term ? `/items?${new URLSearchParams({ q: term, limit: '5' })}` : null);
  useEffect(() => { const d = box.current; if (d && !d.open) d.showModal(); }, []);
  const low = term.toLowerCase();
  const groups: [string, Hit[]][] = ([
    ['Khata', term ? (parties.data?.rows ?? []).slice(0, 5).map((p) => ({ icon: 'khata', title: p.name, note: [p.type === 'CUSTOMER' ? 'Customer' : 'Supplier', p.mobile].filter(Boolean).join(', '), end: <Balance paise={p.balancePaise} />, href: `/app/khata?id=${p.id}` })) : []],
    ['Bills', term ? (bills.data?.rows ?? []).slice(0, 5).map((b) => ({ icon: 'bill', title: `${BILL_LABEL[b.type]} ${b.number}`, note: `${b.partyName}, ${niceDay(b.billDate)}`, end: <span className="money">{rupees(b.totalPaise)}</span>, href: `/app/bills/view?id=${b.id}` })) : []],
    ['Items', term ? (items.data ?? []).map((i) => ({ icon: 'box', title: i.name, note: rupees(i.salePricePaise), end: i.kind === 'PRODUCT' ? <span className="money">{qty(i.stockMilli)} {i.unit}</span> : 'Service', href: `/app/items?id=${i.id}` })) : []],
    ['Go to', GO.filter(([, title, , role]) => (!role || can(role)) && title.toLowerCase().includes(low)).map(([icon, title, href]) => ({ icon, title, href }))],
  ] as [string, Hit[]][]).filter(([, h]) => h.length);
  const hits = groups.flatMap(([, h]) => h);
  const now = Math.min(at, hits.length - 1);
  const open = (h?: Hit) => { if (h) { close(); router.push(h.href); } };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); open(hits[now]); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const next = (now + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % (hits.length || 1);
    setAt(next); document.getElementById(`hit-${next}`)?.scrollIntoView({ block: 'nearest' });
  };
  const busy = !!term && (parties.isFetching || bills.isFetching || items.isPending);
  let n = -1;
  return (
    <dialog ref={box} aria-label="Search" onCancel={(e) => { e.preventDefault(); close(); }} onPointerDown={(e) => { if (e.target === box.current) close(); }} className="mx-auto mt-3 w-[calc(100%-1.5rem)] max-w-xl overflow-hidden rounded-2xl bg-white p-0 text-body shadow-pop backdrop:bg-body/45 sm:mt-[12dvh]">
      <div className="flex items-center gap-3 border-b border-line px-4"><Icon name="search" className="text-muted" />
        <input autoFocus role="combobox" aria-expanded aria-controls="hits" aria-activedescendant={hits.length ? `hit-${now}` : undefined} aria-label="Search customers, bills, items and pages" placeholder="Search customers, bills, items" value={text} onChange={(e) => { setText(e.target.value); setAt(0); }} onKeyDown={key} className="h-14 min-w-0 flex-1 bg-transparent text-lg outline-none placeholder:text-muted/70" />
        <button type="button" onClick={close} className="cursor-pointer rounded-md px-2 py-1 text-[15px] font-medium text-muted hover:bg-paper">Close</button></div>
      <div id="hits" role="listbox" aria-label="Results" className="max-h-[60dvh] overflow-y-auto p-2">
        {groups.map(([name, list]) => <div key={name} role="group" aria-label={name}><p className="px-3 pt-2 pb-1 text-sm text-muted">{name}</p>{list.map((h) => { n++; const i = n; return (
          <div key={h.href} id={`hit-${i}`} role="option" aria-selected={i === now} onClick={() => open(h)} onPointerMove={() => i !== now && setAt(i)} className={cx('flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2', i === now && 'bg-petrol-soft')}>
            <Icon name={h.icon} className="text-muted" /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{h.title}</span>{h.note && <span className="block truncate text-sm text-muted">{h.note}</span>}</span><span className="text-[15px]">{h.end}</span></div>); })}</div>)}
        {!hits.length && <p className="px-3 py-8 text-center text-muted" role="status">{busy ? 'Searching…' : `Nothing found for “${term}”. Try a name, mobile number or bill number.`}</p>}
      </div>
    </dialog>
  );
}
