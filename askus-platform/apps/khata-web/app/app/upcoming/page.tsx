'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { fromPaise, niceDay, rupees, shiftDay, toPaise, today } from '@/lib/format';
import { PartyPick } from '@/lib/pick';
import { useGet, useSave } from '@/lib/shop';
import type { Bill, Mode, Party } from '@/lib/types';
import { AmountInput, Button, Check, Choice, DateInput, Dialog, Empty, Field, Figures, Input, Load, PageHead, Select, Tag, btn, cx } from '@/lib/ui';
import { useClientId } from '../khata/forms';

interface Repeat { id: string; category: string; amountPaise: number; mode: Mode; note: string | null; monthDay: number; nextOn: string; auto: boolean }
interface Plan { id: string; partyId: string; partyName: string; billId: string | null; billNumber: string | null; amountPaise: number; dueOn: string; note: string | null; paidAt: string | null }
interface Upcoming { today: string; repeats: Repeat[]; planned: Plan[]; paid: Plan[] }
type Due = { on: string; paise: number; name: string; repeat?: Repeat; plan?: Plan };
type Open = { is: 'repeat'; r?: Repeat } | { is: 'plan' } | { is: 'pay'; d: Due } | { is: 'change'; p: Plan } | null;
const nth = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

/** What the shop has to pay in the coming weeks: costs that come back every month, and suppliers. */
export default function UpcomingPage() {
  const q = useGet<Upcoming>('/upcoming');
  const [open, setOpen] = useState<Open>(null);
  const skip = useSave<Repeat>((r, call) => call('POST', `/upcoming/repeats/${r.id}/skip`, { dueOn: r.nextOn }), { say: 'Skipped for this month' });
  const d = q.data, now = d?.today ?? today();
  const all: Due[] = d ? [...d.repeats.map((r) => ({ on: r.nextOn, paise: r.amountPaise, name: r.category, repeat: r })), ...d.planned.map((p) => ({ on: p.dueOn, paise: p.amountPaise, name: p.partyName, plan: p }))].sort((a, b) => a.on.localeCompare(b.on)) : [];
  const until = (day: string) => all.filter((x) => x.on <= day).reduce((s, x) => s + x.paise, 0);
  const due = all.filter((x) => x.on <= now), later = all.filter((x) => x.on > now);
  const months = [...new Set(later.map((x) => x.on.slice(0, 7)))];
  const close = () => setOpen(null);
  const row = (x: Due) => <li key={(x.repeat ?? x.plan)!.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line py-3">
    <button type="button" onClick={() => setOpen(x.repeat ? { is: 'repeat', r: x.repeat } : { is: 'change', p: x.plan! })} className="min-w-44 flex-1 cursor-pointer text-left"><span translate="no" className="block font-medium hover:underline">{x.name}{x.on < now && <span className="ml-2"><Tag waits>Late</Tag></span>}</span><span className="block text-sm text-muted">{[niceDay(x.on, { day: 'numeric', month: 'short' }), x.repeat ? `every month${x.repeat.auto ? ', adds itself' : ''}` : x.plan!.billNumber ? `bill ${x.plan!.billNumber}` : 'supplier', (x.repeat ?? x.plan)!.note].filter(Boolean).join(', ')}</span></button>
    <b className="money text-[17px]">{rupees(x.paise)}</b>
    {!x.repeat?.auto && <span className="flex gap-1">{x.repeat && x.on <= now && <Button small tone="quiet" disabled={skip.isPending} onClick={() => skip.mutate(x.repeat!)}>Skip</Button>}<Button small tone={x.on <= now ? 'ink' : 'plain'} onClick={() => setOpen({ is: 'pay', d: x })}>Paid</Button></span>}</li>;
  return <div className="max-w-4xl"><PageHead title="Payments to come"><Button tone="plain" onClick={() => setOpen({ is: 'plan' })}>Plan a supplier payment</Button><Button onClick={() => setOpen({ is: 'repeat' })}>Add a monthly cost</Button></PageHead>
    <Load q={q}>{d && (all.length || d.paid.length ? <>
      <Figures className="mb-8" rows={[['To pay now', rupees(until(now))], ['Until ' + niceDay(shiftDay(now, 7), { day: 'numeric', month: 'short' }), rupees(until(shiftDay(now, 7)))], ['Until ' + niceDay(shiftDay(now, 30), { day: 'numeric', month: 'short' }), rupees(until(shiftDay(now, 30)))]]} />
      {due.length > 0 && <section className="mb-9"><h2 className="mb-2 text-lg font-semibold">To pay now</h2><ul className="border-b border-line">{due.map(row)}</ul></section>}
      {months.map((m) => <section key={m} className="mb-9"><h2 className="mb-2 flex justify-between gap-4 text-lg font-semibold"><span>{niceDay(`${m}-01`, { month: 'long', year: 'numeric' })}</span><span className="money text-muted">{rupees(later.filter((x) => x.on.startsWith(m)).reduce((s, x) => s + x.paise, 0))}</span></h2><ul className="border-b border-line">{later.filter((x) => x.on.startsWith(m)).map(row)}</ul></section>)}
      {!all.length && <p className="mb-9 text-muted">Nothing is waiting to be paid.</p>}
      {d.paid.length > 0 && <section><h2 className="mb-2 text-lg font-semibold">Paid to suppliers</h2><ul className="border-b border-line">{d.paid.map((p) => <li key={p.id} className="flex justify-between gap-4 border-t border-line py-2.5"><span><Link translate="no" href={p.billId ? `/app/bills/view?id=${p.billId}` : `/app/khata?id=${p.partyId}`} className="font-medium hover:underline">{p.partyName}</Link><span className="block text-sm text-muted">{[`Paid ${niceDay(p.paidAt)}`, p.billNumber && `bill ${p.billNumber}`, p.note].filter(Boolean).join(', ')}</span></span><b className="money">{rupees(p.amountPaise)}</b></li>)}</ul></section>}
    </> : <Empty title="Nothing planned yet" action={<Button onClick={() => setOpen({ is: 'repeat' })}>Add a monthly cost</Button>}>Add rent, electricity or a loan once and it comes back every month. Plan what you owe suppliers, so no date is missed.</Empty>)}</Load>
    {open?.is === 'repeat' && <Dialog title={open.r ? open.r.category : 'Add a monthly cost'} onClose={close}><RepeatForm r={open.r} done={close} /></Dialog>}
    {open?.is === 'plan' && <Dialog title="Plan a supplier payment" onClose={close}><PlanForm done={close} /></Dialog>}
    {open?.is === 'change' && <Dialog title={open.p.partyName} onClose={close}><ChangeForm p={open.p} done={close} /></Dialog>}
    {open?.is === 'pay' && <Dialog title={`Paid to ${open.d.name}`} onClose={close}><PayForm d={open.d} done={close} /></Dialog>}</div>;
}
const MODES: [Mode, string][] = [['CASH', 'Cash'], ['ONLINE', 'Online']];
const COSTS = ['Rent', 'Electricity', 'Phone and internet', 'Water', 'Shop insurance', 'Security', 'Loan repayment'];

function RepeatForm({ r, done }: { r?: Repeat; done: () => void }) {
  const [v, setV] = useState({ category: r?.category ?? '', amount: fromPaise(r?.amountPaise), mode: r?.mode ?? ('CASH' as Mode), nextOn: r?.nextOn ?? today(), auto: r?.auto ?? false, note: r?.note ?? '' });
  const [ending, setEnding] = useState(false);
  const paise = toPaise(v.amount);
  const save = useSave<void>((_, call) => call(r ? 'PUT' : 'POST', `/upcoming/repeats${r ? `/${r.id}` : ''}`, { category: v.category, amountPaise: paise, mode: v.mode, nextOn: v.nextOn, auto: v.auto, note: v.note }), { say: r ? 'Changes saved' : 'Added', then: done });
  const end = useSave<void>((_, call) => call('DELETE', `/upcoming/repeats/${r!.id}`), { say: 'It no longer comes back', then: done });
  const day = Number((r && r.nextOn === v.nextOn ? String(r.monthDay) : v.nextOn.slice(8)) || 1);
  if (ending) return <div><p className="mb-4">{r!.category} no longer comes back. What you already paid stays in the cashbook.</p><div className="flex gap-2"><Button tone="gave" busy={end.isPending} onClick={() => end.mutate()}>Stop it</Button><Button tone="plain" onClick={() => setEnding(false)}>Keep it</Button></div></div>;
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (paise) save.mutate(); }}>
    <Field label="What for" hint="Loan repayments, bank deposits and owner withdrawals are not counted as expenses"><Input required autoFocus={!r} list="costs" maxLength={60} value={v.category} onChange={(e) => setV({ ...v, category: e.target.value })} /></Field><datalist id="costs">{COSTS.map((c) => <option key={c} value={c} />)}</datalist>
    <Field label="Amount" hint="You can change it each time you pay" error={v.amount && !paise ? 'Enter an amount like 12000' : null}><AmountInput required value={v.amount} onChange={(e) => setV({ ...v, amount: e.target.value })} /></Field>
    <Field label="Next due on" hint={v.nextOn ? `Then on the ${nth(day)} of every month${day > 28 ? ', or the last day of a shorter one' : ''}` : undefined}><DateInput required min={r && r.nextOn < today() ? r.nextOn : today()} value={v.nextOn} onChange={(e) => setV({ ...v, nextOn: e.target.value })} /></Field>
    <Choice label="Paid by" value={v.mode} onChange={(mode) => setV({ ...v, mode })} options={MODES} />
    <Check label="Add it to the cashbook by itself" hint="For costs that always go out on their day, like a bank instalment. Off means it waits until you press Paid." checked={v.auto} onChange={(e) => setV({ ...v, auto: e.target.checked })} />
    <Field label="Details"><Input maxLength={300} value={v.note} onChange={(e) => setV({ ...v, note: e.target.value })} /></Field>
    <div className="flex gap-2"><Button type="submit" busy={save.isPending}>{r ? 'Save changes' : 'Add monthly cost'}</Button>{r && <Button tone="danger" onClick={() => setEnding(true)}>Stop it</Button>}</div></form>;
}

const split = (total: number, n: number) => Array.from({ length: n }, (_, i) => Math.floor(total / n / 100) * 100 + (i === n - 1 ? total - Math.floor(total / n / 100) * 100 * n : 0));
const GAP: Record<string, number> = { week: 7, two: 14, month: 0 };
/** The same day of a later month, or its last day. */
const months = (day: string, n: number) => { const [y, m, d] = day.split('-').map(Number); const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate(); return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10); };
function PlanForm({ done }: { done: () => void }) {
  const clientId = useClientId();
  const [party, setParty] = useState<Party | null>(null);
  const [billId, setBill] = useState(''); const [amount, setAmount] = useState(''); const [times, setTimes] = useState('1'); const [gap, setGap] = useState('month'); const [first, setFirst] = useState(shiftDay(today(), 7)); const [note, setNote] = useState('');
  const bills = useGet<{ rows: Bill[] }>(party ? `/bills?${new URLSearchParams({ partyId: party.id, type: 'PURCHASE', status: 'unpaid' })}` : null);
  const open = (bills.data?.rows ?? []).filter((b) => b.partyId === party?.id && !b.cancelledAt && b.paidPaise < b.totalPaise);
  const paise = toPaise(amount), n = Math.max(1, Math.min(36, Number(times) || 1));
  const parts = paise && first ? split(paise, n).map((amountPaise, i) => ({ amountPaise, dueOn: GAP[gap] ? shiftDay(first, GAP[gap] * i) : months(first, i) })) : [];
  const ok = !!party && parts.length > 0 && parts.every((p) => p.amountPaise > 0);
  const save = useSave<void>((_, call) => call('POST', '/upcoming/payments', { clientId, partyId: party!.id, billId: billId || undefined, note, parts }), { say: 'Payment planned', then: done });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (ok) save.mutate(); }}>
    <PartyPick type="SUPPLIER" label="Supplier" party={party} onPick={(p) => { setParty(p); setBill(''); if (p && p.balancePaise < 0) setAmount(String(-p.balancePaise / 100)); }} />
    {open.length > 0 && <Field label="For which bill" hint="The payment is then written on that bill too"><Select value={billId} onChange={(e) => { setBill(e.target.value); const b = open.find((x) => x.id === e.target.value); if (b) setAmount(String((b.totalPaise - b.paidPaise) / 100)); }}><option value="">No bill, just their khata</option>{open.map((b) => <option key={b.id} value={b.id}>{b.referenceNo ?? b.number}, {rupees(b.totalPaise - b.paidPaise)} left</option>)}</Select></Field>}
    <Field label="Amount in all" error={amount && !paise ? 'Enter an amount like 15000' : null}><AmountInput required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field>
    <div className="grid grid-cols-2 gap-4"><Field label="Number of payments"><Input inputMode="numeric" pattern="[1-9]|[12][0-9]|3[0-6]" title="1 to 36" value={times} onChange={(e) => setTimes(e.target.value)} /></Field><Field label={n > 1 ? 'First one on' : 'Pay on'}><DateInput required min={today()} value={first} onChange={(e) => setFirst(e.target.value)} /></Field></div>
    {n > 1 && <Choice label="Then" value={gap} onChange={setGap} options={[['week', 'Every week'], ['two', 'Every 2 weeks'], ['month', 'Every month']]} />}
    {n > 1 && parts.length > 0 && <ul className="max-h-48 overflow-y-auto rounded-lg bg-paper px-4 py-2 tabular-nums">{parts.map((p, i) => <li key={i} className="flex justify-between py-1"><span>{niceDay(p.dueOn)}</span><b className="money">{rupees(p.amountPaise)}</b></li>)}</ul>}
    <Field label="Details"><Input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    <Button type="submit" className="w-full" disabled={!ok} busy={save.isPending}>{n > 1 ? `Plan ${n} payments` : 'Plan payment'}</Button></form>;
}
function ChangeForm({ p, done }: { p: Plan; done: () => void }) {
  const [amount, setAmount] = useState(fromPaise(p.amountPaise)); const [dueOn, setDue] = useState(p.dueOn); const [note, setNote] = useState(p.note ?? '');
  const paise = toPaise(amount);
  const save = useSave<void>((_, call) => call('PUT', `/upcoming/payments/${p.id}`, { amountPaise: paise, dueOn, note }), { say: 'Changes saved', then: done });
  const drop = useSave<void>((_, call) => call('DELETE', `/upcoming/payments/${p.id}`), { say: 'Taken off the plan', then: done });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (paise) save.mutate(); }}><p className="text-muted">{p.billNumber ? `For bill ${p.billNumber}. ` : ''}<Link href={p.billId ? `/app/bills/view?id=${p.billId}` : `/app/khata?id=${p.partyId}`} className="font-medium text-petrol underline">{p.billId ? 'Open the bill' : 'Open their khata'}</Link></p>
    <Field label="Amount" error={paise ? null : 'Enter an amount like 5000'}><AmountInput required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field><Field label="Pay on"><DateInput required min={p.dueOn < today() ? p.dueOn : today()} value={dueOn} onChange={(e) => setDue(e.target.value)} /></Field><Field label="Details"><Input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    <div className="flex flex-wrap gap-2"><Button type="submit" disabled={!paise} busy={save.isPending}>Save changes</Button><Button tone="danger" busy={drop.isPending} onClick={() => drop.mutate()}>Take it off the plan</Button></div></form>;
}
function PayForm({ d, done }: { d: Due; done: () => void }) {
  const [amount, setAmount] = useState(fromPaise(d.paise)); const [mode, setMode] = useState<Mode>(d.repeat?.mode ?? 'CASH'); const [entryDate, setDate] = useState(today());
  const paise = toPaise(amount);
  const save = useSave<void>((_, call) => (d.repeat ? call('POST', `/upcoming/repeats/${d.repeat.id}/add`, { dueOn: d.on, amountPaise: paise, mode, entryDate }) : call('POST', `/upcoming/payments/${d.plan!.id}/pay`, { amountPaise: paise, mode, entryDate })), { say: 'Payment recorded', then: done });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (paise) save.mutate(); }}><p>{d.repeat ? 'It goes into the cashbook, and comes back next month.' : `It goes into ${d.name}’s khata and the cashbook${d.plan!.billNumber ? `, and on bill ${d.plan!.billNumber}` : ''}.`}</p>
    <Field label="Amount" error={paise ? null : 'Enter an amount like 5000'}><AmountInput big autoFocus required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field><Choice label="Paid by" value={mode} onChange={setMode} options={MODES} /><Field label="Date"><DateInput required max={today()} value={entryDate} onChange={(e) => setDate(e.target.value)} /></Field><Button type="submit" className="w-full" disabled={!paise} busy={save.isPending}>Record payment</Button></form>;
}
