'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { niceDay, qty, rupees, today } from '@/lib/format';
import { Menu } from '@/lib/menu';
import { useGet, useSave } from '@/lib/shop';
import { Button, Check, DateInput, Dialog, Empty, Field, Input, Load, Tag } from '@/lib/ui';

interface Monthly { id: string; partyId: string; partyName: string; totalPaise: number; monthDay: number; nextOn: string; payWithin: number | null; auto: boolean; problem: string | null; lastBillId: string | null; lastNumber: string | null; lastDate: string | null; items: { name: string; qtyMilli: number; unit: string }[] }
interface List { today: string; rows: Monthly[] }

export function MonthlyBills() {
  const q = useGet<List>('/monthly-bills');
  const [open, setOpen] = useState<{ row: Monthly; what: 'edit' | 'stop' } | null>(null);
  const make = useSave<Monthly, List & { billId: string | null }>((r, call) => call('POST', `/monthly-bills/${r.id}/make`, { dueOn: r.nextOn }), { say: 'Bill made' });
  const skip = useSave<Monthly>((r, call) => call('POST', `/monthly-bills/${r.id}/skip`, { dueOn: r.nextOn }), { say: 'This month was skipped' });
  const copy = useSave<Monthly>((r, call) => call('PATCH', `/monthly-bills/${r.id}`, { billId: r.lastBillId }), { say: 'Next bills will be like the last one' });
  const stop = useSave<string>((id, call) => call('DELETE', `/monthly-bills/${id}`), { say: 'Stopped', then: () => setOpen(null) });
  const busy = make.isPending || skip.isPending || copy.isPending;
  return <div className="mt-4 max-w-4xl"><Load q={q}>{q.data?.rows.length ? <ul className="border-b border-line">{q.data.rows.map((r) => { const due = r.nextOn <= q.data!.today; return <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line py-3">
      <div className="min-w-0 flex-1 basis-64"><p><Link translate="no" href={`/app/khata?id=${r.partyId}`} className="font-medium hover:underline">{r.partyName}</Link> {due && <Tag waits>{r.problem ? 'Not made' : 'Due today'}</Tag>}</p>
        <p translate="no" className="truncate text-sm text-muted">{r.items.slice(0, 3).map((i) => `${i.name} ${qty(i.qtyMilli)} ${i.unit}`).join(', ')}{r.items.length > 3 && ` +${r.items.length - 3}`}</p>
        <p className="text-sm text-muted">Next on {niceDay(r.nextOn)}{r.auto ? ', made by itself' : ', you make it'}{r.lastBillId && <>, last was <Link href={`/app/bills/view?id=${r.lastBillId}`} className="text-petrol underline">{r.lastNumber}</Link></>}</p>
        {r.problem && <p className="mt-1 rounded-lg bg-marigold-soft px-3 py-1.5 text-[15px]">{r.problem}</p>}</div>
      <b className="money text-[17px]">{rupees(r.totalPaise)}</b>
      <div className="flex gap-2">{due && <Button small disabled={busy} onClick={() => make.mutate(r)}>Make bill</Button>}<Menu small rows={[{ label: 'Change', run: () => setOpen({ row: r, what: 'edit' }) }, !!r.lastBillId && { label: 'Copy from the last bill', run: () => copy.mutate(r) }, { label: 'Skip this month', run: () => skip.mutate(r) }, { label: 'Stop', danger: true, run: () => setOpen({ row: r, what: 'stop' }) }]} /></div></li>; })}</ul>
      : <Empty title="No monthly bills">For milk, tuition, rent or anything you sell every month. Open a sale bill and choose “Repeat every month”.</Empty>}</Load>
    {open?.what === 'edit' && <Dialog title="Change monthly bill" onClose={() => setOpen(null)}><MonthlyForm row={open.row} done={() => setOpen(null)} /></Dialog>}
    {open?.what === 'stop' && <Dialog title="Stop this monthly bill?" onClose={() => setOpen(null)}><p className="mb-4">Bills already made stay as they are. No new ones are made.</p><div className="flex gap-2"><Button tone="gave" busy={stop.isPending} onClick={() => stop.mutate(open.row.id)}>Stop</Button><Button tone="plain" onClick={() => setOpen(null)}>Keep it</Button></div></Dialog>}
  </div>;
}
/** A new one is a copy of the bill it is started from. */
export function MonthlyForm({ row, billId, first, done }: { row?: Monthly; billId?: string; first?: string; done: () => void }) {
  const [nextOn, setNext] = useState(row?.nextOn ?? first ?? today());
  const [within, setWithin] = useState(row ? (row.payWithin === null ? '' : String(row.payWithin)) : '7');
  const [auto, setAuto] = useState(row?.auto ?? true);
  const days = within.trim() ? Number(within) : null;
  const bad = days !== null && !(Number.isInteger(days) && days >= 0 && days <= 90);
  const save = useSave<void>((_, call) => call(row ? 'PATCH' : 'POST', row ? `/monthly-bills/${row.id}` : '/monthly-bills', { ...(billId ? { billId } : {}), nextOn, payWithin: days, auto }), { say: row ? 'Changes saved' : 'It will repeat every month', then: done });
  const day = Number(nextOn.slice(8));
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!bad) save.mutate(); }}>
    {!row && <p>A bill just like this one is made every month, for the same customer, items and prices.</p>}
    <Field label="Next bill on" hint={day > 28 ? 'In shorter months it is made on the last day.' : undefined}><DateInput required min={row && row.nextOn < today() ? row.nextOn : today()} value={nextOn} onChange={(e) => setNext(e.target.value)} /></Field>
    <Field label="Days to pay" hint="Leave empty for no due date" error={bad ? 'Enter 0 to 90 days' : null}><Input inputMode="numeric" value={within} onChange={(e) => setWithin(e.target.value)} /></Field>
    <Check label="Make it by itself" hint="Early that morning. The customer’s khata and your stock are updated. Off means you get a reminder and make it with one tap." checked={auto} onChange={(e) => setAuto(e.target.checked)} />
    <Button type="submit" className="w-full" disabled={bad || !nextOn} busy={save.isPending}>{row ? 'Save changes' : 'Repeat every month'}</Button></form>;
}
