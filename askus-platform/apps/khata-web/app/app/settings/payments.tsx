'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { publicUrl } from '@/lib/api';
import { when } from '@/lib/bell';
import { useGet, useSave, useShop } from '@/lib/shop';
import type { Gateway } from '@/lib/types';
import { Button, Dialog, Field, Input, Load, Tag, btn, useToast } from '@/lib/ui';

/** Connects the shop's own Razorpay account, so customers can pay by link. */
export function Payments() {
  const { can } = useShop();
  const q = useGet<Gateway>('/gateway');
  const [edit, setEdit] = useState(false); const [stopping, setStopping] = useState(false);
  const stop = useSave<void>((_, call) => call('DELETE', '/gateway'), { say: 'Payment links stopped', then: () => setStopping(false) });
  const g = q.data;
  if (!can('owner')) return <p className="text-muted">{g?.ready ? 'Payment links are on. ' : 'Payment links are not set up. '}Only the owner can change this, because it is connected to the shop’s payment account.</p>;
  return <Load q={q}>{g && (!g.keyId || edit ? <KeyForm g={g} done={() => setEdit(false)} /> : <div className="max-w-xl space-y-8">
    <section><p className="flex flex-wrap items-center gap-3 text-lg font-semibold">{g.ready ? 'Payment links are on' : 'Payment links are stopped'}{g.test && <Tag waits>Test keys</Tag>}</p><p className="mt-1 text-muted">Key {g.keyId}. Payments go to your own Razorpay account, never through Askus.</p>
      <div className="mt-4 flex flex-wrap gap-2">{g.ready ? <><Link href="/app/payment-links" className={btn('ink')}>Open payment links</Link><Button tone="plain" onClick={() => setEdit(true)}>Change keys</Button><Button tone="danger" onClick={() => setStopping(true)}>Stop</Button></> : <Button onClick={() => setEdit(true)}>Turn on again</Button>}</div></section>
    <section><h2 className="text-lg font-semibold">Let Razorpay tell us about payments</h2><p className="mt-1">{g.heardAt ? <>Working. Razorpay last sent a message on {when(g.heardAt)}.</> : <>Nothing has come from Razorpay yet. Until this is done, press “Check if paid” on a link yourself.</>}</p>
      <ol className="mt-4 list-decimal space-y-4 pl-5"><li>In your Razorpay dashboard, open Account and settings, then Webhooks, and add a new one.</li><li>Paste this address.<Copy label="Webhook address" value={publicUrl(g.hookPath!)} /></li><li>Paste this secret.<Copy label="Webhook secret" value={g.hookSecret!} secret /></li><li>Tick these events: payment_link.paid, payment_link.cancelled and payment_link.expired. Then save.</li></ol></section>
    {stopping && <Dialog title="Stop payment links?" onClose={() => setStopping(false)}><p className="mb-4">No new links can be made. Links you already sent keep working, and payments on them are still written down.</p><div className="flex gap-2"><Button tone="gave" busy={stop.isPending} onClick={() => stop.mutate()}>Stop payment links</Button><Button tone="plain" onClick={() => setStopping(false)}>Keep them on</Button></div></Dialog>}</div>)}</Load>;
}
function Copy({ label, value, secret }: { label: string; value: string; secret?: boolean }) {
  const toast = useToast();
  const [show, setShow] = useState(!secret);
  return <span className="mt-1.5 flex gap-2"><Input readOnly aria-label={label} type={show ? 'text' : 'password'} autoComplete="off" value={value} onFocus={(e) => { setShow(true); e.target.select(); }} /><Button tone="plain" onClick={() => navigator.clipboard.writeText(value).then(() => toast(`${label} copied`), () => toast('Select it and copy it', true))}>Copy</Button></span>;
}
function KeyForm({ g, done }: { g: Gateway; done: () => void }) {
  const [keyId, setKeyId] = useState(g.keyId ?? ''); const [keySecret, setSecret] = useState('');
  const same = !!g.keyId && keyId.trim() === g.keyId;
  const save = useSave<void>((_, call) => call('PUT', '/gateway', { keyId, ...(keySecret ? { keySecret } : {}) }), { say: 'Razorpay is connected', then: done });
  return <form className="max-w-xl space-y-5" autoComplete="off" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
    <div><h2 className="text-lg font-semibold">Get paid by link</h2><p className="mt-1">Send a customer a link. They pay by UPI, card or net banking, and the payment is written in the khata, on the bill and in the cashbook by itself.</p><p className="mt-3 text-muted">This uses your own Razorpay account. Razorpay takes its fee from each payment and settles the rest in your bank. Your UPI QR code stays free and works without this.</p></div>
    <Field label="Key ID" hint="In Razorpay: Account and settings, then API keys"><Input required placeholder="rzp_live_" autoComplete="off" spellCheck={false} pattern="\s*rzp_(test|live)_[A-Za-z0-9]{6,40}\s*" title="It starts with rzp_live_ or rzp_test_" value={keyId} onChange={(e) => setKeyId(e.target.value)} /></Field>
    <Field label="Key secret" hint={same ? 'Leave empty to keep the one you saved' : 'Kept locked on our server. Nobody can see it again, not even you.'}><Input type="password" required={!same} autoComplete="new-password" spellCheck={false} value={keySecret} onChange={(e) => setSecret(e.target.value)} /></Field>
    <div className="flex gap-2"><Button type="submit" disabled={save.isPending}>{save.isPending ? 'Asking Razorpay…' : 'Connect Razorpay'}</Button>{g.keyId && <Button tone="plain" onClick={done}>Back</Button>}</div></form>;
}
