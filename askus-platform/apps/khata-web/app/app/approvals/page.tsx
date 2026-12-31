'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { when } from '@/lib/bell';
import { niceDay, qty, rupees } from '@/lib/format';
import { useGet, useSave } from '@/lib/shop';
import type { Approval } from '@/lib/types';
import { Button, Dialog, Empty, Field, Input, Load, PageHead, Tag, btn } from '@/lib/ui';

const WORD: Record<Approval['status'], string> = { WAITING: 'Waiting', APPROVED: 'Approved', REJECTED: 'Rejected', WITHDRAWN: 'Taken back' };
export default function Approvals() {
  const q = useGet<{ canApprove: boolean; waiting: number; rows: Approval[] }>('/approvals');
  const d = q.data;
  const waiting = d?.rows.filter((r) => r.status === 'WAITING') ?? [], past = d?.rows.filter((r) => r.status !== 'WAITING') ?? [];
  return <div className="max-w-3xl"><PageHead title="Approvals" note={!d ? '\u00a0' : d.canApprove ? 'What your team has asked you to allow.' : 'What you have asked for.'}>{d?.canApprove && <Link href="/app/settings?tab=approvals" className={btn('plain')}>Set limits</Link>}</PageHead>
    <Load q={q}>{d && (d.rows.length ? <>
      {waiting.length > 0 && <ul className="mb-10 space-y-4">{waiting.map((a) => <li key={a.id}><Request a={a} canApprove={d.canApprove} /></li>)}</ul>}
      {past.length > 0 && <section><h2 className="mb-1 text-lg font-semibold">Decided</h2><ul className="border-b border-line">{past.map((a) => <li key={a.id} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1 border-t border-line py-3"><div className="min-w-0 flex-1 basis-64"><p className="font-medium">{a.billNumber && a.billId ? <Link href={`/app/bills/view?id=${a.billId}`} className="underline decoration-line underline-offset-4">{a.title}</Link> : a.purchaseOrderId ? <Link href={`/app/orders?id=${a.purchaseOrderId}`} className="underline decoration-line underline-offset-4">{a.title}</Link> : a.title}</p><p className="text-sm text-muted">{a.askedByName ?? 'Someone'} asked{a.decidedAt && `, ${a.status === 'WITHDRAWN' ? 'taken back' : `${a.decidedByName ?? 'someone'} decided`} ${when(a.decidedAt)}`}</p>{a.answer && <p className="mt-1 text-[15px]">“{a.answer}”</p>}</div><Tag>{WORD[a.status]}</Tag></li>)}</ul></section>}</>
      : <Empty title="Nothing to approve">{d.canApprove ? 'When someone on your team goes above a limit you set, or wants to change or cancel a bill, it shows here.' : 'When something you do needs a yes from the owner, you can ask, and it shows here.'}</Empty>)}</Load></div>;
}
function Request({ a, canApprove }: { a: Approval; canApprove: boolean }) {
  const [open, setOpen] = useState<'approve' | 'reject' | null>(null);
  const [note, setNote] = useState('');
  const decide = useSave<'approve' | 'reject'>((how, call) => call('POST', `/approvals/${a.id}/${how}`, { note }), { say: open === 'reject' ? 'Rejected' : 'Approved and done', then: () => setOpen(null) });
  const back = useSave<void>((_, call) => call('POST', `/approvals/${a.id}/withdraw`), { say: 'Request taken back' });
  const day = a.payload.billDate ?? a.payload.orderDate;
  return <article className="rounded-xl border border-line p-4 sm:p-5"><h2 className="text-lg font-semibold">{a.title}</h2><p className="text-[15px] text-muted">{a.mine ? 'You' : a.askedByName ?? 'Someone'} asked, {when(a.createdAt)}</p>
    <p className="mt-2">{a.reason}</p>{a.note && <p className="mt-1">“{a.note}”</p>}
    {a.kind !== 'BILL' && a.kind !== 'PURCHASE_ORDER' && a.billId && <p className="mt-2"><Link href={`/app/bills/view?id=${a.billId}`} className="font-medium text-petrol underline">See the bill as it is now</Link></p>}
    {!!a.payload.lines?.length && <><p className="mt-3 text-sm text-muted">{a.kind === 'BILL_EDIT' ? 'How it will be' : 'What is on it'}{day && `, dated ${niceDay(day)}`}{a.payload.couponCode && `, coupon ${a.payload.couponCode}`}</p>
      <ul className="mt-1 border-y border-line py-1.5 tabular-nums">{a.payload.lines.map((l, i) => <li key={i} className="flex justify-between gap-4 py-1"><span translate="no">{l.name}, {qty(l.qtyMilli)} {l.unit}</span><span className="text-right">{rupees(l.pricePaise)} each{!!l.discountPaise && <span className="block text-sm text-muted">{rupees(l.discountPaise)} off</span>}</span></li>)}<li className="flex justify-between gap-4 py-1 font-semibold"><span>Total with GST</span><span>{rupees(a.amountPaise)}</span></li></ul></>}
    <div className="mt-4 flex flex-wrap gap-2">{canApprove && <><Button onClick={() => setOpen('approve')}>Approve</Button><Button tone="danger" onClick={() => setOpen('reject')}>Reject</Button></>}{a.mine && <Button tone="plain" busy={back.isPending} onClick={() => back.mutate()}>Take back</Button>}</div>
    {open && <Dialog title={open === 'approve' ? 'Approve this?' : 'Reject this?'} onClose={() => setOpen(null)}><form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); decide.mutate(open); }}><p>{a.title}</p><p className="text-muted">{open === 'approve' ? 'It is carried out right away, just as shown.' : `${a.askedByName ?? 'They'} will be told. Nothing is saved.`}</p><Field label="Message"><Input autoFocus maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field><div className="flex gap-2"><Button type="submit" tone={open === 'reject' ? 'gave' : 'ink'} busy={decide.isPending}>{open === 'approve' ? 'Approve' : 'Reject'}</Button><Button tone="plain" onClick={() => setOpen(null)}>Go back</Button></div></form></Dialog>}</article>;
}
