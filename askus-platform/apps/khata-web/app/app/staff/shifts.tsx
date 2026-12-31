'use client';
import { type FormEvent, useState } from 'react';
import { api } from '@/lib/api';
import { niceDay, shiftDay, today } from '@/lib/format';
import { Icon } from '@/lib/icon';
import { useGet, useSave, useShop } from '@/lib/shop';
import { Avatar, Button, Dialog, Empty, Field, Input, Load, Tag, cx } from '@/lib/ui';

interface Shift { id: string; name: string; startsAt: string; endsAt: string }
interface Day { dayDate: string; shiftId: string | null; shiftName: string | null; inAt: string | null; outAt: string | null; late: boolean }
interface Person { id: string; name: string; days: Day[] }
interface Week { from: string; today: string; shifts: Shift[]; people: Person[] }
type Cell = { employeeId: string; dayDate: string; shiftId: string | null };
const monday = (day: string) => shiftDay(day, -((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7));
const clock = (t: string) => new Date(t).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
/** 21:30 in the words people use. */
const hour = (t: string) => clock(`2000-01-01T${t}:00+05:30`);
const for24 = (t: string | null) => (t ? new Date(t).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '');

/** Who works when, and when they came and left. */
export function Shifts() {
  const { base } = useShop();
  const [from, setFrom] = useState(monday(today()));
  const [open, setOpen] = useState<'shifts' | { person: Person; day: string } | null>(null);
  const q = useGet<Week>(`/shifts?from=${from}`);
  const now = useGet<Week>(`/shifts?from=${today()}`);
  const plan = useSave<Cell[]>((cells, call) => call('PUT', `/shifts/week?from=${from}`, { cells }));
  const copy = useSave<void>(async (_, call) => {
    const before = await api<Week>('GET', `${base}/shifts?from=${shiftDay(from, -7)}`);
    const live = new Set(before.shifts.map((s) => s.id));
    const cells = before.people.flatMap((p) => p.days.filter((x) => x.shiftId && live.has(x.shiftId)).map((x) => ({ employeeId: p.id, dayDate: shiftDay(x.dayDate, 7), shiftId: x.shiftId })));
    if (!cells.length) throw new Error('The week before has no shifts');
    return call('PUT', `/shifts/week?from=${from}`, { cells });
  }, { say: 'Copied from the week before' });
  const d = q.data;
  const days = Array.from({ length: 7 }, (_, i) => shiftDay(from, i));
  if (d && !d.people.length) return <Empty title="No staff yet">Add your staff first. Then plan their shifts here.</Empty>;
  if (d && !d.shifts.length) return <><Empty title="No shifts yet" action={<Button onClick={() => setOpen('shifts')}>Add a shift</Button>}>Name your working hours once, like Morning from 9 to 2. Then choose who works when.</Empty>{open && <ShiftsDialog rows={d.shifts} close={() => setOpen(null)} />}</>;
  return <>
    {now.data && <Today w={now.data} />}
    <div className="mt-10 mb-3 flex flex-wrap items-center justify-between gap-3"><h2 className="text-lg font-semibold">{niceDay(from, { day: 'numeric', month: 'short' })} to {niceDay(shiftDay(from, 6), { day: 'numeric', month: 'short' })}</h2><div className="flex flex-wrap gap-2"><Button small tone="plain" className="!px-2.5" aria-label="Week before" onClick={() => setFrom(shiftDay(from, -7))}><Icon name="left" /></Button><Button small tone="plain" disabled={from === monday(today())} onClick={() => setFrom(monday(today()))}>This week</Button><Button small tone="plain" className="!px-2.5" aria-label="Week after" onClick={() => setFrom(shiftDay(from, 7))}><Icon name="right" /></Button><Button small tone="plain" busy={copy.isPending} onClick={() => copy.mutate()}>Copy the week before</Button><Button small tone="plain" onClick={() => setOpen('shifts')}>Shifts</Button></div></div>
    <Load q={q}>{d && <div className="overflow-x-auto rounded-xl border border-line"><table className="w-full min-w-[60rem] table-fixed text-[15px]"><thead><tr className="bg-paper text-left text-sm text-muted"><th className="sticky left-0 z-10 w-40 bg-paper px-4 py-2 font-medium">Name</th>{days.map((day) => <th key={day} className={cx('px-1.5 py-2 font-medium', day === today() && 'text-petrol')}>{niceDay(day, { weekday: 'short', day: 'numeric' })}</th>)}</tr></thead>
      <tbody>{d.people.map((p) => <tr key={p.id} className="border-t border-line align-top"><th translate="no" className="sticky left-0 z-10 truncate bg-white px-4 py-3 text-left font-medium">{p.name}</th>{days.map((day) => { const x = p.days.find((k) => k.dayDate === day); const gone = x?.shiftId && !d.shifts.some((s) => s.id === x.shiftId); return <td key={day} className="px-1.5 py-2">
        <select aria-label={`Shift of ${p.name} on ${niceDay(day, { weekday: 'long', day: 'numeric', month: 'long' })}`} value={x?.shiftId ?? ''} disabled={plan.isPending} onChange={(e) => plan.mutate([{ employeeId: p.id, dayDate: day, shiftId: e.target.value || null }])} className={cx('h-9 w-full cursor-pointer appearance-none truncate rounded-md border px-2', x?.shiftId ? 'border-petrol/25 bg-petrol-soft font-medium' : 'border-line bg-white text-muted')}><option value="">Off</option>{gone && <option value={x.shiftId!}>{x.shiftName}</option>}{d.shifts.map((s) => <option translate="no" key={s.id} value={s.id}>{s.name}</option>)}</select>
        {day <= today() && <button type="button" onClick={() => setOpen({ person: p, day })} className="mt-1 w-full cursor-pointer px-1 text-left text-sm leading-snug text-muted hover:text-body hover:underline">{x?.inAt ? <>{clock(x.inAt)}{x.outAt ? ` to ${clock(x.outAt)}` : ''}{x.late && <span className="block font-medium text-body"><i aria-hidden className="mr-1 inline-block size-2 rounded-full bg-marigold" />Late</span>}</> : 'Add times'}</button>}</td>; })}</tr>)}</tbody></table></div>}</Load>
    <p className="mt-3 text-sm text-muted">Late means more than 10 minutes after the shift starts. Salary follows attendance, not these times.</p>
    {open === 'shifts' && <ShiftsDialog rows={d?.shifts ?? []} close={() => setOpen(null)} />}
    {open && typeof open === 'object' && <Dialog title={open.person.name} onClose={() => setOpen(null)}><Times p={open.person} day={open.day} from={from} done={() => setOpen(null)} /></Dialog>}</>;
}
function Today({ w }: { w: Week }) {
  const go = useSave<{ employeeId: string; what: 'IN' | 'OUT' }>((v, call) => call('POST', '/shifts/clock', v));
  return <section><h2 className="mb-2 text-lg font-semibold">Today</h2><ul className="border-b border-line">{w.people.map((p) => { const x = p.days.find((k) => k.dayDate === w.today); const s = w.shifts.find((k) => k.id === x?.shiftId); return <li key={p.id} className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line py-3"><Avatar name={p.name} /><span className="min-w-36 flex-1"><span translate="no" className="block font-medium">{p.name}</span><span className="block text-sm text-muted">{s ? `${s.name}, ${hour(s.startsAt)} to ${hour(s.endsAt)}` : x?.shiftName ?? 'No shift today'}</span></span>
    {x?.inAt && <span className="flex items-center gap-2 text-[15px] tabular-nums">{x.late && <Tag waits>Late</Tag>}In {clock(x.inAt)}{x.outAt && `, left ${clock(x.outAt)}`}</span>}
    {!x?.inAt ? <Button small disabled={go.isPending} onClick={() => go.mutate({ employeeId: p.id, what: 'IN' })}>Came in</Button> : !x.outAt && <Button small tone="plain" disabled={go.isPending} onClick={() => go.mutate({ employeeId: p.id, what: 'OUT' })}>Left</Button>}</li>; })}</ul></section>;
}
function Times({ p, day, from, done }: { p: Person; day: string; from: string; done: () => void }) {
  const x = p.days.find((k) => k.dayDate === day);
  const [a, setA] = useState(for24(x?.inAt ?? null)); const [b, setB] = useState(for24(x?.outAt ?? null));
  const save = useSave<void>((_, call) => call('PUT', `/shifts/times?from=${from}`, { employeeId: p.id, dayDate: day, in: a || null, out: b || null }), { say: 'Times saved', then: done });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}><p className="text-muted">{niceDay(day, { weekday: 'long', day: 'numeric', month: 'long' })}</p><div className="grid grid-cols-2 gap-4"><Field label="Came in"><Input type="time" value={a} onChange={(e) => setA(e.target.value)} /></Field><Field label="Left" hint={a && b && b < a ? 'On the day after' : undefined}><Input type="time" value={b} onChange={(e) => setB(e.target.value)} /></Field></div><Button type="submit" className="w-full" busy={save.isPending}>Save times</Button></form>;
}
function ShiftsDialog({ rows, close }: { rows: Shift[]; close: () => void }) {
  const [edit, setEdit] = useState<Shift | 'new' | null>(rows.length ? null : 'new');
  const drop = useSave<string>((id, call) => call('DELETE', `/shifts/${id}`), { say: 'Shift removed' });
  return <Dialog title="Shifts" onClose={close}>{edit ? <ShiftForm s={edit === 'new' ? undefined : edit} done={() => (rows.length ? setEdit(null) : close())} /> : <><ul className="mb-4 border-b border-line">{rows.map((s) => <li key={s.id} className="flex items-center justify-between gap-3 border-t border-line py-2.5"><span><span translate="no" className="block font-medium">{s.name}</span><span className="text-sm text-muted">{hour(s.startsAt)} to {hour(s.endsAt)}</span></span><span className="flex gap-1"><Button small tone="quiet" onClick={() => setEdit(s)}>Change</Button><Button small tone="quiet" className="!text-gave" disabled={drop.isPending} onClick={() => drop.mutate(s.id)}>Remove</Button></span></li>)}</ul><Button onClick={() => setEdit('new')}>Add a shift</Button></>}</Dialog>;
}
function ShiftForm({ s, done }: { s?: Shift; done: () => void }) {
  const [v, setV] = useState({ name: s?.name ?? '', startsAt: s?.startsAt ?? '09:00', endsAt: s?.endsAt ?? '18:00' });
  const save = useSave<void>((_, call) => call(s ? 'PUT' : 'POST', `/shifts${s ? `/${s.id}` : ''}`, v), { say: 'Shift saved', then: done });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}><Field label="Name"><Input required autoFocus maxLength={40} placeholder="Morning" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></Field><div className="grid grid-cols-2 gap-4"><Field label="Starts at"><Input type="time" required value={v.startsAt} onChange={(e) => setV({ ...v, startsAt: e.target.value })} /></Field><Field label="Ends at" hint={v.endsAt < v.startsAt ? 'On the day after' : undefined}><Input type="time" required value={v.endsAt} onChange={(e) => setV({ ...v, endsAt: e.target.value })} /></Field></div><Button type="submit" className="w-full" busy={save.isPending}>Save shift</Button></form>;
}
