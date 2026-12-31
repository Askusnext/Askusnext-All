'use client';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { when } from '@/lib/bell';
import { niceDay, rupees } from '@/lib/format';
import { useGet, useSave, useShop } from '@/lib/shop';
import { Button, Check, Empty, Field, Input, Load, PageHead, Select, Tabs, Tag, btn } from '@/lib/ui';
import { SENT } from '../khata/about';

interface Row { id: string; status: string; channel: string; error: string | null; automatic: boolean; askedPaise: number; partyId: string; name: string; mobile: string | null; balancePaise: number; dueDate: string | null; createdAt: string; url?: string | null }
interface Rule { enabled: boolean; beforeDays: number | null; onDue: boolean; repeatDays: number | null; sendHour: number; sendsItself: boolean }
type Tab = 'send' | 'follow' | 'sent' | 'auto';
export default function Reminders() {
  const { can } = useShop();
  const router = useRouter();
  const tab = (useSearchParams().get('tab') as Tab) ?? 'send';
  const q = useGet<Row[]>('/reminders');
  const wait = q.data?.filter((r) => r.status === 'READY' || r.status === 'FAILED') ?? [];
  const past = q.data?.filter((r) => r.status !== 'READY' && r.status !== 'FAILED') ?? [];
  const open = useSave<string>((id, call) => call('POST', `/reminders/${id}/opened`));
  return <div className="max-w-3xl"><PageHead title="Reminders" note="Who to ask for payment today, and who to call back." />
    <Tabs label="Show" value={tab} onChange={(t) => router.replace(`/app/reminders?tab=${t}`, { scroll: false })} options={[['send', wait.length ? `To send (${wait.length})` : 'To send'], ['follow', 'Follow-ups'], ['sent', 'Sent'], ...(can('shop') ? [['auto', 'Automatic'] as [Tab, string]] : [])]} />
    <div className="pt-5">{tab === 'auto' && can('shop') ? <RuleTab /> : tab === 'follow' ? <FollowUps /> : <Load q={q}>{tab === 'send' ? (wait.length ? <><p className="mb-3 text-muted">Send opens WhatsApp on this device with the message ready. Nothing goes until you press send there.</p><ul className="border-b border-line">{wait.map((r) => <li key={r.id} className="flex items-center justify-between gap-4 border-t border-line py-3"><Link href={`/app/khata?id=${r.partyId}`} className="min-w-0 hover:underline"><span translate="no" className="block truncate font-medium">{r.name}</span><span className="text-sm text-muted">{r.status === 'FAILED' ? `Could not be sent. ${r.error ?? ''}` : r.dueDate ? `Due ${niceDay(r.dueDate)}` : r.mobile}</span></Link><span className="flex shrink-0 items-center gap-3"><b className="money text-gave">{rupees(r.balancePaise)}</b>{r.url && <a href={r.url} target="_blank" rel="noreferrer" onClick={() => open.mutate(r.id)} className={btn('ink', true)}>Send</a>}</span></li>)}</ul></>
      : <Empty title="No reminders waiting" action={can('shop') && <Link href="/app/reminders?tab=auto" className={btn('plain')}>Set up automatic reminders</Link>}>Customers with a due date come here by themselves when reminders are on. You can also remind anyone from their khata.</Empty>)
      : past.length ? <ul className="border-b border-line">{past.map((r) => <li key={r.id} className="flex items-center justify-between gap-4 border-t border-line py-3"><Link href={`/app/khata?id=${r.partyId}`} className="min-w-0 hover:underline"><span translate="no" className="block truncate font-medium">{r.name}</span><span className="text-sm text-muted">{when(r.createdAt)}, {r.channel === 'WHATSAPP' ? 'WhatsApp' : r.channel === 'SMS' ? 'SMS' : 'copied'}{r.automatic ? ', automatic' : ''}</span></Link><span className="flex shrink-0 items-center gap-3"><Tag>{SENT[r.status]}</Tag><b className="money">{rupees(r.askedPaise)}</b></span></li>)}</ul> : <Empty title="Nothing sent yet">Reminders you send are listed here with the amount you asked for.</Empty>}</Load>}</div></div>;
}
function FollowUps() {
  const q = useGet<{ id: string; text: string; followUpOn: string; partyId: string; partyName: string; mobile: string | null }[]>('/follow-ups');
  const done = useSave<string>((id, call) => call('PATCH', `/notes/${id}`, { done: true }), { say: 'Marked as done' });
  return <Load q={q}>{q.data?.length ? <ul className="border-b border-line">{q.data.map((n) => <li key={n.id} className="flex items-start justify-between gap-4 border-t border-line py-3"><div className="min-w-0"><Link translate="no" href={`/app/khata?id=${n.partyId}`} className="font-medium hover:underline">{n.partyName}</Link><p className="break-words">{n.text}</p><p className="text-sm text-muted">For {niceDay(n.followUpOn)}</p></div><span className="flex shrink-0 gap-2">{n.mobile && <a href={`tel:${n.mobile}`} className={btn('plain', true)}>Call</a>}<Button small disabled={done.isPending} onClick={() => done.mutate(n.id)}>Done</Button></span></li>)}</ul>
    : <Empty title="No follow-ups for today">Open a customer, choose Bills, notes and points, and add a note with a day to follow up.</Empty>}</Load>;
}
function RuleTab() { const q = useGet<Rule>('/reminders/rule'); return <Load q={q}>{q.data && <RuleForm key={JSON.stringify(q.data)} r={q.data} />}</Load>; }
function RuleForm({ r }: { r: Rule }) {
  const [enabled, setEnabled] = useState(r.enabled); const [before, setBefore] = useState(r.beforeDays !== null); const [beforeDays, setBeforeDays] = useState(String(r.beforeDays ?? 2)); const [onDue, setOnDue] = useState(r.onDue); const [repeat, setRepeat] = useState(r.repeatDays !== null); const [repeatDays, setRepeatDays] = useState(String(r.repeatDays ?? 7)); const [hour, setHour] = useState(r.sendHour);
  const whole = (s: string, most: number) => (/^\d{1,2}$/.test(s) && Number(s) >= 1 && Number(s) <= most ? Number(s) : null);
  const bad = enabled && ((before && !whole(beforeDays, 30)) || (repeat && !whole(repeatDays, 60)) || (!before && !onDue && !repeat));
  const save = useSave<void>((_, call) => call('PUT', '/reminders/rule', { enabled, beforeDays: before ? whole(beforeDays, 30) : null, onDue, repeatDays: repeat ? whole(repeatDays, 60) : null, sendHour: hour }), { say: 'Reminder settings saved' });
  const clock = (h: number) => `${h % 12 || 12} ${h < 12 ? 'am' : 'pm'}`;
  const past = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Kolkata' }).format(new Date())) >= hour;
  return <form className="max-w-lg space-y-5" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!bad) save.mutate(); }}>
    <Check label="Prepare reminders by themselves" hint="For customers who owe you, have a mobile number and have a due date" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
    {enabled && <fieldset className="space-y-4 border-l-2 border-body pl-5"><legend className="sr-only">When to remind</legend>
      <div className="flex flex-wrap items-center gap-3"><Check label="Before the due date" checked={before} onChange={(e) => setBefore(e.target.checked)} />{before && <span className="flex items-center gap-2"><Input aria-label="Days before" inputMode="numeric" value={beforeDays} onChange={(e) => setBeforeDays(e.target.value)} className="!h-9 !w-16" />days</span>}</div>
      <Check label="On the due date" checked={onDue} onChange={(e) => setOnDue(e.target.checked)} />
      <div className="flex flex-wrap items-center gap-3"><Check label="Again after it, every" checked={repeat} onChange={(e) => setRepeat(e.target.checked)} />{repeat && <span className="flex items-center gap-2"><Input aria-label="Days between reminders" inputMode="numeric" value={repeatDays} onChange={(e) => setRepeatDays(e.target.value)} className="!h-9 !w-16" />days</span>}</div>
      <Field label="At" hint={past ? `${clock(hour)} has passed today, so changes work from tomorrow` : 'Starts today'}><Select value={hour} onChange={(e) => setHour(Number(e.target.value))} className="!w-32">{Array.from({ length: 11 }, (_, i) => i + 9).map((h) => <option key={h} value={h}>{clock(h)}</option>)}</Select></Field></fieldset>}
    <p className="rounded-lg bg-paper px-4 py-3 text-[15px]">{r.sendsItself ? 'They are sent from your WhatsApp business number, and you can see when each one is read.' : 'They wait for you under To send, and you send each one from your phone. Sending by itself needs a WhatsApp Business API account, which is not connected on this server.'}</p>
    <Button type="submit" disabled={bad} busy={save.isPending}>Save</Button></form>;
}
