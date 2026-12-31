'use client';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { type ReactNode, Suspense, useEffect, useState } from 'react';
import { ApiError, api, fromErp, session } from '@/lib/api';
import { Bell } from '@/lib/bell';
import { Brand } from '@/lib/brand';
import { Finder } from '@/lib/finder';
import { Icon, type IconName } from '@/lib/icon';
import { useWords } from '@/lib/lang/pick';
import { LoadBackup } from '@/lib/restore';
import { ShopContext } from '@/lib/shop';
import { ShopForm } from '@/lib/shop-form';
import { HOME } from '@/lib/site';
import { TellProvider } from '@/lib/tell';
import type { Permission, Shop } from '@/lib/types';
import { Button, Dialog, Load, cx, useToast } from '@/lib/ui';

type Need = Permission | null;
const NAV: [string, string, Need, IconName, group?: string][] = [
  ['/app', 'Home', 'reports', 'home'], ['/app/khata', 'Khata', null, 'khata'], ['/app/bills', 'Bills', null, 'bill'], ['/app/items', 'Items', null, 'box'], ['/app/counter', 'Counter', null, 'till'],
  ['/app/orders', 'Purchase orders', 'orders', 'truck', 'Orders'], ['/app/online', 'Online shop', 'orders', 'cart'], ['/app/ratings', 'Ratings', 'shop', 'star'],
  ['/app/cash', 'Cashbook', 'money', 'cash', 'Money'], ['/app/expenses', 'Expenses', 'money', 'expense'], ['/app/upcoming', 'Payments to come', 'money', 'calendar'], ['/app/payment-links', 'Payment links', null, 'link'], ['/app/reports', 'Reports', 'reports', 'report'], ['/app/insights', 'Insights', 'reports', 'trend'],
  ['/app/reminders', 'Reminders', null, 'clock', 'Shop'], ['/app/approvals', 'Approvals', null, 'check'], ['/app/staff', 'Staff', 'staff', 'staff'], ['/app/card', 'Business card', null, 'card'], ['/app/deleted', 'Deleted entries', 'entries', 'bin'], ['/app/settings', 'Settings', null, 'settings'], ['/app/help', 'Help', null, 'help'],
];
/** On a phone the settings pages are listed one by one, so each is two taps away. */
const MORE: [string, string, Need, IconName][] = [
  ...NAV.slice(4, -2).map(([h, n, p, i]) => [h, n, p, i] as [string, string, Need, IconName]),
  ['/app/settings?tab=qr', 'My UPI QR', null, 'qr'], ['/app/settings?tab=shop', 'Shop details', 'shop', 'shop'], ['/app/settings?tab=team', 'Team', 'shop', 'staff'], ['/app/settings?tab=account', 'My account', null, 'phone'], ['/app/help', 'Help', null, 'help'], ['/app/settings', 'All settings', null, 'settings'],
];

export default function AppLayout({ children }: { children: ReactNode }) {
  const router = useRouter();
  const path = usePathname();
  const client = useQueryClient();
  const toast = useToast();
  const [ready, setReady] = useState(false);
  const worded = useWords();
  const [erp, setErp] = useState(false);
  const [chosen, setChosen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [loading, setLoading] = useState(false);
  const [more, setMore] = useState(false);
  const [finding, setFinding] = useState(false);
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!document.querySelector('dialog[open]')) setFinding(true); } };
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, []);
  useEffect(() => {
    if (!session.get()) return router.replace('/login');
    // A notification opens the shop it is about.
    const url = new URL(location.href), asked = url.searchParams.get('shop');
    if (asked) { localStorage.setItem('khata_shop', asked); url.searchParams.delete('shop'); router.replace(url.pathname.slice(HOME.length) + url.search); }
    setErp(fromErp());
    setChosen(localStorage.getItem('khata_shop'));
    setReady(true);
  }, [router]);
  const q = useQuery<Shop[], ApiError>({ queryKey: ['shops'], queryFn: () => api('GET', '/businesses'), enabled: ready });
  const choose = (id: string) => { localStorage.setItem('khata_shop', id); setChosen(id); setAdding(false); setLoading(false); router.push('/app/khata'); };
  const create = useMutation<Shop, ApiError, object>({
    mutationFn: (v) => api('POST', '/businesses', v),
    onSuccess: async (s) => { await client.invalidateQueries({ queryKey: ['shops'] }); choose(s.id); },
    onError: (e) => toast(e.message, true),
  });
  const shop = q.data?.find((s) => s.id === chosen) ?? q.data?.[0];

  if (!ready || !worded || !q.data) return <Load q={{ isPending: !q.error, error: q.error, refetch: q.refetch }}>{null}</Load>;
  if (!shop) return (
    <main className="mx-auto max-w-lg px-5 py-10"><div className="flex items-center justify-between gap-4"><Brand />{erp && <a href="/" className="font-medium text-petrol underline">Back to Askus ERP</a>}</div><h1 className="mt-10 mb-1 text-3xl font-bold">Set up your shop</h1><p className="mb-6 text-muted">You can add GST and other details later in Settings.</p><ShopForm label="Create shop" busy={create.isPending} onSave={(v) => create.mutate(v)} /><p className="mt-6 border-t border-line pt-5">Had a shop here before? <Button tone="quiet" small onClick={() => setLoading(true)}>Load a backup</Button></p>{loading && <Dialog title="Load a backup" onClose={() => setLoading(false)}><LoadBackup open={choose} /></Dialog>}</main>
  );
  const allowed = (p: Need) => !p || shop.permissions.includes(p);
  const nav = NAV.filter(([, , r]) => allowed(r));
  const active = (href: string) => (href === '/app' ? path === '/app' : path === href.split('?')[0] || path.startsWith(`${href}/`));
  const main = nav.filter(([href]) => ['/app', '/app/khata', '/app/bills', '/app/items'].includes(href));
  const inMore = !main.some(([h]) => active(h));
  const picker = (
    <label className="relative block min-w-0 flex-1 md:flex-none"><span className="sr-only">Shop</span><Icon name="shop" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-petrol" />
      <select value={shop.id} onChange={(e) => (e.target.value === 'new' ? setAdding(true) : choose(e.target.value))} className="h-11 w-full cursor-pointer appearance-none truncate rounded-lg border border-line bg-white pr-8 pl-10 font-semibold hover:border-muted/50">
        {q.data.map((s) => <option translate="no" key={s.id} value={s.id}>{s.name}</option>)}<option value="new">Add another shop…</option>
      </select><Icon name="down" className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted" /></label>
  );
  return (
    <ShopContext.Provider value={{ shop, shops: q.data, choose }}>
      <div className="md:grid md:min-h-dvh md:grid-cols-[224px_1fr]">
        <aside className="sticky top-0 z-20 flex items-center gap-2 bg-paper px-4 py-2.5 md:h-dvh md:flex-col md:items-stretch md:gap-3 md:px-3 md:pt-5">
          <div className="hidden px-2 pb-1 md:block"><Brand href="/app/khata" /></div>
          {picker}
          <div className="flex shrink-0 gap-2"><button type="button" onClick={() => setFinding(true)} aria-label="Search" className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-lg border border-line bg-white text-muted hover:border-muted/50 md:flex md:w-auto md:min-w-0 md:flex-1 md:items-center md:gap-2 md:px-2.5"><Icon name="search" /><span className="hidden flex-1 text-left md:block">Search</span><kbd className="hidden rounded bg-paper px-1.5 text-sm whitespace-nowrap md:block" style={{ fontFamily: 'inherit' }}>Ctrl K</kbd></button><Bell key={shop.id} /></div>
          <nav aria-label="Main" className="quiet-scroll -mx-1 hidden min-h-0 flex-1 overflow-y-auto px-1 pb-5 md:block">{nav.map(([href, name, , icon, group]) => <div key={href}>
            {group && <p className="px-3 pt-3 pb-1 text-sm text-muted">{group}</p>}
            <Link href={href} aria-current={active(href) ? 'page' : undefined} className={cx('mb-0.5 flex h-[38px] items-center gap-3 rounded-lg px-3 font-medium transition-colors', active(href) ? 'bg-petrol text-white' : 'text-body/80 hover:bg-paper-deep hover:text-body')}><Icon name={icon} />{name}</Link></div>)}</nav>
          {erp && <a href="/" className="mb-4 hidden h-[38px] shrink-0 items-center gap-3 rounded-lg px-3 font-medium text-body/80 transition-colors hover:bg-paper-deep hover:text-body md:flex"><Icon name="left" />Back to Askus ERP</a>}
        </aside>
        <TellProvider key={shop.id}><main className="min-h-[calc(100dvh-4rem)] min-w-0 bg-white px-4 pt-5 pb-28 max-md:rounded-t-2xl md:my-2.5 md:mr-2.5 md:min-h-0 md:rounded-2xl md:px-8 md:py-7 md:shadow-page"><Suspense key={shop.id}>{children}</Suspense></main></TellProvider>
      </div>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-20 flex border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        {main.map(([href, name, , icon]) => <Link key={href} href={href} aria-current={active(href) ? 'page' : undefined} className={cx('flex h-16 flex-1 flex-col items-center justify-center gap-0.5 text-sm font-medium', active(href) ? 'text-petrol' : 'text-muted')}><span className={cx('rounded-full px-4 py-0.5', active(href) && 'bg-petrol-soft')}><Icon name={icon} className="size-6" /></span>{name}</Link>)}
        <button type="button" onClick={() => setMore(true)} className={cx('flex h-16 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 text-sm font-medium', inMore ? 'text-petrol' : 'text-muted')}><span className={cx('rounded-full px-4 py-0.5', inMore && 'bg-petrol-soft')}><Icon name="menu" className="size-6" /></span>More</button>
      </nav>
      {more && <Dialog title="More" onClose={() => setMore(false)}><div className="grid grid-cols-3 gap-2">{MORE.filter(([, , r]) => allowed(r)).map(([href, name, , icon]) => <Link key={href} href={href} onClick={() => setMore(false)} className="flex h-24 flex-col items-center justify-center gap-2 rounded-xl bg-paper px-1 text-center text-[15px] font-medium"><Icon name={icon} className="size-6 text-petrol" />{name}</Link>)}</div>{erp && <a href="/" className="mt-4 flex h-12 items-center justify-center gap-2 border-t border-line pt-3 font-medium text-petrol"><Icon name="left" />Back to Askus ERP</a>}</Dialog>}
      {finding && <Finder close={() => setFinding(false)} />}
      {adding && <Dialog title="Add a shop" onClose={() => setAdding(false)}><ShopForm label="Create shop" busy={create.isPending} onSave={(v) => create.mutate(v)} /><p className="mt-5 border-t border-line pt-4">Have a backup file? <Button tone="quiet" small onClick={() => { setAdding(false); setLoading(true); }}>Load a backup</Button></p></Dialog>}
      {loading && <Dialog title="Load a backup" onClose={() => setLoading(false)}><LoadBackup open={choose} /></Dialog>}
    </ShopContext.Provider>
  );
}
