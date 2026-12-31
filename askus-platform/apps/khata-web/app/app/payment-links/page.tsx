'use client';
import Link from 'next/link';
import { useState } from 'react';
import { LinkRow, PayLinkForm } from '@/lib/pay-link';
import { PartyPick } from '@/lib/pick';
import { useGet, useShop } from '@/lib/shop';
import type { Gateway, Party, PayLink } from '@/lib/types';
import { Button, Dialog, Empty, Load, PageHead, Tabs, btn } from '@/lib/ui';

type Tab = 'all' | PayLink['status'];
export default function PaymentLinks() {
  const { can } = useShop();
  const [tab, setTab] = useState<Tab>('all');
  const [offset, setOffset] = useState(0);
  const [making, setMaking] = useState(false);
  const gate = useGet<Gateway>('/gateway');
  const q = useGet<PayLink[]>(`/payment-links?${new URLSearchParams({ ...(tab === 'all' ? {} : { status: tab }), offset: String(offset) })}`);
  const ready = gate.data?.ready;
  return <div className="max-w-4xl"><PageHead title="Payment links">{can('owner') && ready && <Link href="/app/settings?tab=payments" className={btn('plain')}>Set up</Link>}{ready && <Button onClick={() => setMaking(true)}>New payment link</Button>}</PageHead>
    <Load q={gate}>
      {ready === false && !q.data?.length ? <Empty title="Payment links are not set up" action={can('owner') && <Link href="/app/settings?tab=payments" className={btn('ink')}>Set up payment links</Link>}>{can('owner') ? 'Connect your own Razorpay account. Customers then pay by link, and each payment is written down by itself.' : 'The owner can connect the shop’s Razorpay account in Settings.'}</Empty> : <>
        {gate.data?.test && <p className="mb-4 rounded-lg bg-marigold-soft px-4 py-3">These are test keys. No real money moves, but a test payment is still written in the khata.</p>}
        <Tabs label="Show" value={tab} onChange={(t) => { setTab(t); setOffset(0); }} options={[['all', 'All'], ['OPEN', 'Not paid'], ['CHECK', 'Needs checking'], ['PAID', 'Paid'], ['CANCELLED', 'Cancelled']]} />
        <Load q={q}>{q.data?.length ? <ul className="border-b border-line [&>li:first-child]:border-0">{q.data.map((l) => <LinkRow key={l.id} l={l} />)}</ul> : <Empty title={tab === 'all' ? 'No payment links yet' : 'None here'}>{tab === 'all' ? 'Make one here, on a bill, or in a customer’s khata.' : undefined}</Empty>}
          <div className="mt-3 flex gap-2">{offset > 0 && <Button small tone="plain" onClick={() => setOffset(offset - 50)}>Newer</Button>}{q.data?.length === 50 && <Button small tone="plain" onClick={() => setOffset(offset + 50)}>Older</Button>}</div></Load></>}
    </Load>
    {making && <Dialog title="New payment link" onClose={() => setMaking(false)}><Make /></Dialog>}</div>;
}
function Make() {
  const [party, setParty] = useState<Party | null>(null);
  return <div className="space-y-4"><PartyPick type="CUSTOMER" label="Customer" party={party} onPick={setParty} />{party && <PayLinkForm key={party.id} party={party} max={Math.max(party.balancePaise, 0) || undefined} />}</div>;
}
