'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { niceDay, qty, rupees, today } from '@/lib/format';
import { useGet, useSave, useShop } from '@/lib/shop';
import { BILL_LABEL, type Bill, type Party } from '@/lib/types';
import { Button, Check, DateInput, Dialog, Empty, Field, Figures, Input, Load, Tag, Textarea, btn, cx } from '@/lib/ui';
import { useClientId } from './forms';

interface Note { id: string; text: string; followUpOn: string | null; doneAt: string | null; createdAt: string; byName: string | null }
interface Profile { party: Party; billCount: number; totalPaise: number; lastDate: string | null; bills: Bill[]; items: { name: string; unit: string; qtyMilli: number; lastDate: string }[]; notes: Note[]; reminders: { id: string; channel: string; status: string; balancePaise: number; automatic: boolean; error: string | null; createdAt: string }[]; points: number; pointValuePaise: number | null }
export const SENT: Record<string, string> = { READY: 'Waiting for you to send', QUEUED: 'Sending', OPENED: 'Opened to send', SENT: 'Sent', DELIVERED: 'Delivered', READ: 'Read', FAILED: 'Not sent' };
/** Everything known about one customer or supplier beyond their entries. */
export function About({ id }: { id: string }) {
  const { can } = useShop();
  const q = useGet<Profile>(`/parties/${id}/profile`);
  const [open, setOpen] = useState<'note' | 'points' | null>(null);
  const done = useSave<{ id: string; done: boolean }>((v, call) => call('PATCH', `/notes/${v.id}`, { done: v.done }));
  const drop = useSave<string>((nid, call) => call('DELETE', `/notes/${nid}`), { say: 'Note deleted' });
  const d = q.data;
  const customer = d?.party.type === 'CUSTOMER';
  return <div className="mt-5"><Load q={q}>{d && <div className="space-y-8">
    <Figures rows={[[customer ? 'Bought in all' : 'Purchased in all', rupees(d.totalPaise)], ['Bills', d.billCount], ['Last bill', d.lastDate ? niceDay(d.lastDate, { day: 'numeric', month: 'short', year: '2-digit' }) : 'None'], ...(customer && (d.pointValuePaise || d.points) ? [['Points', d.points.toLocaleString('en-IN')] as const] : [])]} />
    {customer && d.points > 0 && d.pointValuePaise && !d.party.archivedAt && <p className="flex flex-wrap items-center gap-3">{d.points.toLocaleString('en-IN')} points are worth {rupees(d.points * d.pointValuePaise)}.<Button small tone="plain" onClick={() => setOpen('points')}>Use points</Button></p>}
    <section><div className="mb-2 flex items-center justify-between"><h3 className="text-lg font-semibold">Notes and follow-ups</h3><Button small tone="plain" onClick={() => setOpen('note')}>Add note</Button></div>
      {d.notes.length ? <ul className="border-b border-line">{d.notes.map((n) => { const late = n.followUpOn && !n.doneAt && n.followUpOn <= today(); return <li key={n.id} className="flex items-start justify-between gap-4 border-t border-line py-3"><div className="min-w-0"><p className={cx('break-words', n.doneAt && 'text-muted line-through')}>{n.text}</p><p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted">{n.followUpOn && !n.doneAt && <Tag waits={!!late}>Follow up {niceDay(n.followUpOn, { day: 'numeric', month: 'short' })}</Tag>}{n.byName}, {niceDay(n.createdAt)}</p></div>
        <span className="flex shrink-0 gap-1">{n.followUpOn && <Button small tone="quiet" disabled={done.isPending} onClick={() => done.mutate({ id: n.id, done: !n.doneAt })}>{n.doneAt ? 'Not done' : 'Done'}</Button>}<Button small tone="quiet" className="!text-gave" disabled={drop.isPending} onClick={() => drop.mutate(n.id)}>Delete</Button></span></li>; })}</ul>
        : <p className="text-muted">Write what they asked for, or a day to call them back. Only your team sees it.</p>}</section>
    <div className="grid grid-cols-1 gap-8 xl:grid-cols-2">
      <section><h3 className="mb-2 text-lg font-semibold">Latest bills</h3>{d.bills.length ? <ul className="border-b border-line">{d.bills.map((b) => <li key={b.id} className="border-t border-line"><Link href={`/app/bills/view?id=${b.id}`} className="flex justify-between gap-3 py-2.5 hover:underline"><span>{BILL_LABEL[b.type]} {b.number}<span className="block text-sm text-muted">{niceDay(b.billDate)}{b.cancelledAt ? ', cancelled' : b.type !== 'ESTIMATE' && b.paidPaise < b.totalPaise ? `, ${rupees(b.totalPaise - b.paidPaise)} left` : ''}</span></span><b className={cx('money', b.cancelledAt && 'text-muted line-through')}>{rupees(b.totalPaise)}</b></Link></li>)}</ul> : <Empty title="No bills yet" action={!d.party.archivedAt && <Link href={`/app/bills/new?party=${id}`} className={btn('plain', true)}>New bill</Link>} />}</section>
      <div className="space-y-8">
        {d.items.length > 0 && <section><h3 className="mb-2 text-lg font-semibold">{customer ? 'Buys most often' : 'You buy most often'}</h3><ul className="border-b border-line">{d.items.map((i) => <li key={i.name} className="flex justify-between gap-3 border-t border-line py-2.5"><span translate="no">{i.name}<span className="block text-sm text-muted">Last on {niceDay(i.lastDate)}</span></span><b className="money">{qty(i.qtyMilli)} {i.unit}</b></li>)}</ul></section>}
        {d.reminders.length > 0 && <section><h3 className="mb-2 text-lg font-semibold">Reminders</h3><ul className="border-b border-line">{d.reminders.map((r) => <li key={r.id} className="flex justify-between gap-3 border-t border-line py-2.5"><span>{SENT[r.status]}<span className="block text-sm text-muted">{niceDay(r.createdAt)}, {r.channel === 'WHATSAPP' ? 'WhatsApp' : r.channel === 'SMS' ? 'SMS' : 'copied'}{r.automatic ? ', automatic' : ''}{r.error ? `, ${r.error}` : ''}</span></span><b className="money">{rupees(r.balancePaise)}</b></li>)}</ul></section>}
      </div>
    </div>
    {open === 'note' && <Dialog title="Add note" onClose={() => setOpen(null)}><NoteForm id={id} done={() => setOpen(null)} /></Dialog>}
    {open === 'points' && <Dialog title="Use points" onClose={() => setOpen(null)}><PointsForm id={id} have={d.points} each={d.pointValuePaise!} done={() => setOpen(null)} /></Dialog>}
    {!can('entries') && <p className="text-sm text-muted">You can delete only the notes you wrote.</p>}
  </div>}</Load></div>;
}
function NoteForm({ id, done }: { id: string; done: () => void }) {
  const [text, setText] = useState(''); const [follow, setFollow] = useState(false); const [day, setDay] = useState(today());
  const save = useSave<void>((_, call) => call('POST', `/parties/${id}/notes`, { text, followUpOn: follow ? day : undefined }), { say: 'Note saved', then: done });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}><Field label="Note"><Textarea required autoFocus maxLength={500} value={text} onChange={(e) => setText(e.target.value)} /></Field><Check label="Remind me to follow up" hint="It shows on Home and under Reminders from that day" checked={follow} onChange={(e) => setFollow(e.target.checked)} />{follow && <Field label="Follow up on"><DateInput required min={today()} value={day} onChange={(e) => setDay(e.target.value)} /></Field>}<Button type="submit" className="w-full" disabled={!text.trim()} busy={save.isPending}>Save note</Button></form>;
}
function PointsForm({ id, have, each, done }: { id: string; have: number; each: number; done: () => void }) {
  const clientId = useClientId();
  const [text, setText] = useState(String(have));
  const points = /^\d{1,8}$/.test(text) ? Number(text) : 0;
  const ok = points > 0 && points <= have;
  const save = useSave<void>((_, call) => call('POST', `/parties/${id}/points`, { points, clientId }), { say: 'Points used', then: done });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (ok) save.mutate(); }}><Field label="Points to use" error={ok ? null : `Enter 1 to ${have}`}><Input autoFocus inputMode="numeric" value={text} onChange={(e) => setText(e.target.value)} /></Field><p>{ok ? `${rupees(points * each)} is taken off what they owe. No cash moves.` : ''}</p><Button type="submit" className="w-full" disabled={!ok} busy={save.isPending}>Use points</Button></form>;
}
