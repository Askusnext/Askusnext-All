'use client';
import { type FormEvent, useState } from 'react';
import { download } from '@/lib/api';
import { fromPaise, niceDay, rupees, shiftDay, toPaise, today } from '@/lib/format';
import { Icon } from '@/lib/icon';
import { useGet, useSave, useShop } from '@/lib/shop';
import type { Employee, Mark } from '@/lib/types';
import { AmountInput, Avatar, Button, Choice, DateInput, Dialog, Empty, Field, Input, Load, PageHead, Tabs, cx, useToast } from '@/lib/ui';
import { useClientId } from '../khata/forms';
import { Shifts } from './shifts';

const MARKS: [Mark, string, string][] = [['PRESENT', 'Present', 'bg-petrol text-white'], ['HALF', 'Half', 'bg-marigold text-body'], ['ABSENT', 'Absent', 'bg-body text-white'], ['LEAVE', 'Leave', 'bg-paper-deep text-body']];
export default function Staff() {
  const [tab, setTab] = useState<'attendance' | 'shifts'>('attendance');
  const [day, setDay] = useState(today());
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const q = useGet<Employee[]>(`/staff?to=${day}`);
  const mark = useSave<{ employeeId: string; status: Mark | null }[]>((marks, call) => call('POST', '/staff/attendance', { dayDate: day, marks }));
  const left = q.data?.filter((e) => !e.status && e.joinedOn <= day) ?? [];
  return <>
    <PageHead title="Staff"><Button onClick={() => setAdding(true)}><Icon name="plus" />Add staff</Button></PageHead>
    <Tabs label="Show" value={tab} onChange={setTab} options={[['attendance', 'Attendance and salary'], ['shifts', 'Shifts and times']]} />
    <div className="pt-5">{tab === 'shifts' ? <Shifts /> : <>
    <div className="mb-4 flex flex-wrap items-center gap-2"><Button tone="plain" className="!px-3" aria-label="Previous day" onClick={() => setDay(shiftDay(day, -1))}><Icon name="left" /></Button><DateInput aria-label="Attendance date" value={day} max={today()} onChange={(e) => e.target.value && setDay(e.target.value)} className="!w-44" /><Button tone="plain" className="!px-3" aria-label="Next day" disabled={day >= today()} onClick={() => setDay(shiftDay(day, 1))}><Icon name="right" /></Button>{left.length > 1 && <Button tone="plain" busy={mark.isPending} onClick={() => mark.mutate(left.map((e) => ({ employeeId: e.id, status: 'PRESENT' })))}>Mark {left.length} present</Button>}</div>
    <Load q={q}>{q.data?.length ? <ul className="border-b border-line">{q.data.map((e) => <li key={e.id} className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line py-3">
      <button type="button" onClick={() => setOpen(e.id)} className="group flex min-w-48 flex-1 cursor-pointer items-center gap-3 text-left"><Avatar name={e.name} /><span><span translate="no" className="block font-medium group-hover:underline">{e.name}</span><span className="text-sm text-muted">{e.duePaise >= 0 ? `Salary due ${rupees(e.duePaise)}` : `Paid ahead ${rupees(-e.duePaise)}`}</span></span></button>
      {e.joinedOn <= day ? <div className="flex gap-1" role="group" aria-label={`Attendance of ${e.name}`}>{MARKS.map(([k, l, c]) => <button key={k} type="button" aria-pressed={e.status === k} disabled={mark.isPending} onClick={() => mark.mutate([{ employeeId: e.id, status: e.status === k ? null : k }])} className={cx('h-10 cursor-pointer rounded-lg border px-3 text-[15px] font-medium', e.status === k ? `${c} border-transparent` : 'border-line text-muted hover:bg-paper')}>{l}</button>)}</div> : <span className="text-muted">Joined {niceDay(e.joinedOn)}</span>}</li>)}</ul>
      : <Empty title="No staff yet" action={<Button onClick={() => setAdding(true)}>Add staff</Button>}>Mark attendance each day and the salary due is worked out for you.</Empty>}</Load></>}</div>
    {adding && <Dialog title="Add staff" onClose={() => setAdding(false)}><StaffForm done={() => setAdding(false)} /></Dialog>}
    {open && <Detail id={open} close={() => setOpen(null)} />}
  </>;
}
function Detail({ id, close }: { id: string; close: () => void }) {
  const [month, setMonth] = useState(today().slice(0, 7));
  const [mode, setMode] = useState<'view' | 'pay' | 'edit' | 'remove'>('view');
  const q = useGet<Employee>(`/staff/${id}?to=${month}-01`);
  const e = q.data;
  const { base } = useShop();
  const toast = useToast();
  const drop = useSave<string>((pid, call) => call('DELETE', `/staff/payments/${pid}`), { say: 'Payment deleted' });
  const remove = useSave<void>((_, call) => call('DELETE', `/staff/${id}`), { say: 'Staff member removed', then: close });
  const KIND: Record<string, string> = { SALARY: 'Salary paid', ADVANCE: 'Advance', BONUS: 'Bonus added', DEDUCTION: 'Deduction' };
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate(), lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const marks = new Map(e?.marks?.map((x) => [Number(x.dayDate.slice(8)), x.status]));
  return <Dialog side title={e?.name ?? 'Staff'} onClose={close}><Load q={q}>{e && (mode === 'pay' ? <PayForm e={e} done={() => setMode('view')} /> : mode === 'edit' ? <StaffForm e={e} done={() => setMode('view')} /> : <>
    <p className="text-muted">{e.duePaise >= 0 ? 'Salary due today' : 'Paid ahead'}</p><p className="figure mt-1 text-[42px]">{rupees(Math.abs(e.duePaise))}</p>
    <p className="mt-1 text-muted">{rupees(e.salaryPaise)} a {e.salaryType === 'MONTHLY' ? 'month' : 'day'}, joined {niceDay(e.joinedOn)}</p>
    {mode === 'remove' ? <div className="my-4"><p className="mb-3">Remove {e.name}? Past payments stay in your reports.</p><div className="flex gap-2"><Button small tone="gave" busy={remove.isPending} onClick={() => remove.mutate()}>Remove</Button><Button small tone="plain" onClick={() => setMode('view')}>Keep</Button></div></div>
      : <div className="my-4 flex gap-2"><Button small onClick={() => setMode('pay')}>Pay or adjust</Button><Button small tone="plain" onClick={() => setMode('edit')}>Edit</Button><Button small tone="danger" onClick={() => setMode('remove')}>Remove</Button></div>}
    <Field label="Attendance"><Input type="month" value={month} max={today().slice(0, 7)} onChange={(x) => x.target.value && setMonth(x.target.value)} /></Field>
    <div className="my-3 grid grid-cols-7 gap-1 text-center">{Array.from({ length: lead }, (_, i) => <span key={`x${i}`} />)}{Array.from({ length: days }, (_, i) => { const k = MARKS.find(([s]) => s === marks.get(i + 1)); return <span key={i} title={k?.[1]} className={cx('rounded py-1.5 text-[15px]', k ? k[2] : 'bg-paper text-muted')}>{i + 1}{k && <span className="sr-only"> {k[1]}</span>}</span>; })}</div>
    <p className="mb-5 text-sm text-muted">Present {e.month.present}, half days {e.month.half}, absent {e.month.absent}, paid leave {e.month.leave}</p>
    {month >= e.joinedOn.slice(0, 7) && <Button small tone="plain" className="-mt-2 mb-5" onClick={() => download(`${base}/staff/${id}/slip?month=${month}`).catch((x) => toast(x.message, true))}>Salary slip for {niceDay(`${month}-01`, { month: 'long' })}</Button>}
    {!!e.payments?.length && <><h3 className="mb-1 font-semibold">Payments</h3><ul>{e.payments.map((p) => <li key={p.id} className="flex items-center justify-between border-t border-line py-2"><span>{KIND[p.kind]}<span className="block text-sm text-muted">{[niceDay(p.payDate), p.note].filter(Boolean).join(', ')}</span></span><span className="flex items-center gap-3"><b className="money">{rupees(p.amountPaise)}</b><button type="button" disabled={drop.isPending} onClick={() => drop.mutate(p.id)} className="cursor-pointer text-sm text-gave underline">Delete</button></span></li>)}</ul></>}
  </>)}</Load></Dialog>;
}
function PayForm({ e, done }: { e: Employee; done: () => void }) {
  const clientId = useClientId();
  const [kind, setKind] = useState<'SALARY' | 'ADVANCE' | 'BONUS' | 'DEDUCTION'>('SALARY'); const [amount, setAmount] = useState(e.duePaise > 0 ? String(e.duePaise / 100) : ''); const [mode, setMode] = useState<'CASH' | 'ONLINE'>('CASH'); const [payDate, setDate] = useState(today()); const [note, setNote] = useState('');
  const paise = toPaise(amount); const cash = kind === 'SALARY' || kind === 'ADVANCE';
  const save = useSave<void>((_, call) => call('POST', `/staff/${e.id}/payments`, { clientId, kind, amountPaise: paise, mode: cash ? mode : undefined, payDate, note }), { say: 'Saved', then: done });
  return <form className="space-y-4" onSubmit={(x: FormEvent) => { x.preventDefault(); if (paise) save.mutate(); }}><Choice label="Type" value={kind} onChange={setKind} options={[['SALARY', 'Salary'], ['ADVANCE', 'Advance'], ['BONUS', 'Bonus'], ['DEDUCTION', 'Cut']]} /><Field label="Amount"><AmountInput big autoFocus required value={amount} onChange={(x) => setAmount(x.target.value)} /></Field>{cash ? <Choice label="Paid by" value={mode} onChange={setMode} options={[['CASH', 'Cash'], ['ONLINE', 'Online']]} /> : <p className="text-muted">{kind === 'BONUS' ? 'Adds to the salary you owe. No money moves yet.' : 'Lowers the salary you owe. No money moves.'}</p>}<Field label="Date"><DateInput required value={payDate} onChange={(x) => setDate(x.target.value)} /></Field><Field label="Note"><Input maxLength={300} value={note} onChange={(x) => setNote(x.target.value)} /></Field><div className="flex gap-2"><Button type="submit" disabled={!paise} busy={save.isPending}>Save</Button><Button tone="plain" onClick={done}>Back</Button></div></form>;
}
function StaffForm({ e, done }: { e?: Employee; done: () => void }) {
  const [name, setName] = useState(e?.name ?? ''); const [mobile, setMobile] = useState(e?.mobile ?? ''); const [salaryType, setType] = useState<'MONTHLY' | 'DAILY'>(e?.salaryType ?? 'MONTHLY'); const [salary, setSalary] = useState(fromPaise(e?.salaryPaise)); const [joinedOn, setJoined] = useState(e?.joinedOn ?? today());
  const paise = toPaise(salary);
  const save = useSave<void>((_, call) => call(e ? 'PATCH' : 'POST', `/staff${e ? `/${e.id}` : ''}`, { name, ...(mobile || e ? { mobile: mobile || null } : {}), salaryType, salaryPaise: paise, joinedOn }), { say: e ? 'Changes saved' : 'Staff added', then: done });
  return <form className="space-y-4" onSubmit={(x: FormEvent) => { x.preventDefault(); if (paise !== null) save.mutate(); }}><Field label="Name"><Input required autoFocus maxLength={120} value={name} onChange={(x) => setName(x.target.value)} /></Field><Field label="Mobile number"><Input type="tel" value={mobile} onChange={(x) => setMobile(x.target.value)} /></Field><Choice label="Salary type" value={salaryType} onChange={setType} options={[['MONTHLY', 'Monthly salary'], ['DAILY', 'Daily wage']]} /><Field label={salaryType === 'MONTHLY' ? 'Salary for a month' : 'Wage for a day'} hint={salaryType === 'MONTHLY' ? 'Days without a mark count as worked. Mark absent to cut a day.' : 'Only days marked present, half or leave are paid.'}><AmountInput required value={salary} onChange={(x) => setSalary(x.target.value)} /></Field><Field label="Joined on" hint="Salary is counted from this day"><DateInput required value={joinedOn} onChange={(x) => setJoined(x.target.value)} /></Field><Button type="submit" className="w-full" busy={save.isPending}>{e ? 'Save changes' : 'Add staff'}</Button></form>;
}
