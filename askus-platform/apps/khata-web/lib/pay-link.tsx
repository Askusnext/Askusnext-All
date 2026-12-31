'use client';
import { type FormEvent, useState } from 'react';
import { when } from './bell';
import { fromPaise, rupees, toPaise } from './format';
import { useGet, useSave, useShop } from './shop';
import type { Gateway, PayLink } from './types';
import { AmountInput, Button, Field, Input, Tag, btn, useToast } from './ui';
import { useClientId } from '@/app/app/khata/forms';

const WORD: Record<PayLink['status'], [string, boolean]> = { OPEN: ['Not paid yet', false], PAID: ['Paid', false], CHECK: ['Needs checking', true], SETTLED: ['Dealt with', false], CANCELLED: ['Cancelled', false] };
/** Payment links can be made once the owner has connected the shop's Razorpay account. */
export const usePayLinks = () => useGet<Gateway>('/gateway').data?.ready === true;

/** Makes a link for a bill or for what a customer owes, then helps to send it. */
export function PayLinkForm({ billId, party, max }: { billId?: string; party?: { id: string }; max?: number }) {
  const clientId = useClientId();
  const [amount, setAmount] = useState(fromPaise(max));
  const [made, setMade] = useState<PayLink | null>(null);
  const paise = toPaise(amount);
  const ok = !!paise && paise >= 100 && (!billId || !max || paise <= max);
  const old = useGet<PayLink[]>(`/payment-links?${new URLSearchParams({ status: 'OPEN', ...(billId ? { billId } : { partyId: party!.id }) })}`);
  const make = useSave<void, PayLink>((_, call) => call('POST', '/payment-links', { clientId, ...(billId ? { billId } : { partyId: party!.id }), amountPaise: paise }), { then: setMade });
  if (made) return <div className="space-y-4"><p translate="no">{made.partyName} can pay <b className="money">{rupees(made.amountPaise)}</b> here by UPI, card or net banking. When Razorpay confirms it, it goes into the khata{billId ? ', the bill' : ''} and the cashbook by itself.</p><SendLink l={made} /></div>;
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (ok) make.mutate(); }}>
    <Field label="Amount" error={ok ? null : billId && max && paise && paise > max ? `Enter up to ${rupees(max)}` : 'Enter ₹1 or more'}><AmountInput big autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
    <Button type="submit" className="w-full" disabled={!ok || make.isPending}>{make.isPending ? 'Making the link…' : 'Make payment link'}</Button>
    <p className="text-sm text-muted">Razorpay takes its fee from this payment. The UPI QR on your bills has no fee, but you have to write the payment yourself.</p>
    {!!old.data?.length && <section><h3 className="mb-1 font-semibold">Links not paid yet</h3><ul>{old.data.map((l) => <LinkRow key={l.id} l={l} plain />)}</ul></section>}</form>;
}
function SendLink({ l }: { l: PayLink }) {
  const { shop } = useShop();
  const toast = useToast();
  const text = `${shop.name}: please pay ${rupees(l.amountPaise)}${l.billNumber ? ` for bill ${l.billNumber}` : ''} here: ${l.url}`;
  const to = l.partyMobile?.replace(/\D/g, '') ?? '';
  return <><div className="flex gap-2"><Input readOnly aria-label="Payment link" value={l.url} onFocus={(e) => e.target.select()} /><Button tone="plain" onClick={() => navigator.clipboard.writeText(l.url).then(() => toast('Link copied'), () => toast('Select the link and copy it', true))}>Copy</Button></div>
    <a href={`https://wa.me/${to}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" className={btn('ink') + ' w-full'}>Send on WhatsApp</a></>;
}
/** One link in a list. `plain` leaves out whose it is, where that is already clear. */
export function LinkRow({ l, plain }: { l: PayLink; plain?: boolean }) {
  const { can } = useShop();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const say = (r: PayLink) => toast(r.status === 'OPEN' ? 'Not paid yet' : WORD[r.status][0]);
  const check = useSave<void, PayLink>((_, call) => call('POST', `/payment-links/${l.id}/check`), { then: say });
  const cancel = useSave<void, PayLink>((_, call) => call('POST', `/payment-links/${l.id}/cancel`), { then: say });
  const settle = useSave<'KHATA' | 'IGNORE'>((as, call) => call('POST', `/payment-links/${l.id}/settle`, { as }), { say: 'Saved' });
  const got = l.receivedPaise ?? 0;
  return <li className="border-t border-line py-3"><div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2"><span className="min-w-40 flex-1">{!plain && <span translate="no" className="block font-medium">{l.partyName}</span>}<span className={plain ? '' : 'block text-sm text-muted'}>{[when(l.createdAt), !plain && l.billNumber && `bill ${l.billNumber}`, l.paidAt && `paid ${when(l.paidAt)}`].filter(Boolean).join(', ')}</span></span>
    <Tag waits={WORD[l.status][1]}>{WORD[l.status][0]}</Tag><b className="money text-[17px]">{rupees(l.status === 'PAID' || l.status === 'CHECK' || l.status === 'SETTLED' ? got : l.amountPaise)}</b></div>
    {l.status === 'OPEN' && <div className="mt-2 -ml-3.5 flex flex-wrap gap-1"><Button small tone="quiet" onClick={() => setOpen(!open)}>Send again</Button><Button small tone="quiet" disabled={check.isPending} onClick={() => check.mutate()}>{check.isPending ? 'Asking Razorpay…' : 'Check if paid'}</Button><Button small tone="quiet" className="!text-gave" disabled={cancel.isPending} onClick={() => cancel.mutate()}>Cancel link</Button></div>}
    {open && l.status === 'OPEN' && <div className="mt-3 max-w-md space-y-3"><SendLink l={l} /></div>}
    {l.status === 'CHECK' && <div className="mt-3 rounded-lg bg-marigold-soft p-4"><p translate="no">{l.partyName} paid {rupees(got)}. {l.problem} It is not in the khata yet.</p>{can('money') ? <div className="mt-3 flex flex-wrap gap-2"><Button small busy={settle.isPending} onClick={() => settle.mutate('KHATA')}>Add {rupees(got)} to their khata</Button><Button small tone="plain" disabled={settle.isPending} onClick={() => settle.mutate('IGNORE')}>I gave it back</Button></div> : <p className="mt-2 text-sm">Someone who can see the cashbook has to decide this.</p>}</div>}</li>;
}
