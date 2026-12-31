'use client';
import Link from 'next/link';
import { type FormEvent, useState } from 'react';
import { fromPaise, niceDay, rupees, toPaise, today } from '@/lib/format';
import { Picture, usePhoto } from '@/lib/photo';
import { useGet, useSave } from '@/lib/shop';
import type { CashEntry } from '@/lib/types';
import { AmountInput, Button, Choice, DateInput, Dialog, Empty, Field, Figures, Input, Load, PageHead, Range, btn, cx, monthStart } from '@/lib/ui';
import { useClientId } from '@/app/app/khata/forms';

interface Cash { cashInHandPaise: number; onlineBalancePaise: number; cashInPaise: number; cashOutPaise: number; onlineInPaise: number; onlineOutPaise: number; rows: CashEntry[] }
const CATS = { IN: ['Cash sale', 'Owner added money', 'Loan taken', 'Other income'], OUT: ['Rent', 'Electricity', 'Transport', 'Tea and food', 'Repairs', 'Phone and internet', 'Owner withdrawal', 'Bank deposit', 'Loan repayment', 'Other'] };
const NOT_EXPENSE = ['Owner withdrawal', 'Bank deposit', 'Loan repayment'];
export function Cashbook({ expenses = false }: { expenses?: boolean }) {
  const [r, setR] = useState({ from: monthStart(), to: today() });
  const [offset, setOffset] = useState(0);
  const [open, setOpen] = useState<'IN' | 'OUT' | CashEntry | null>(null);
  const q = useGet<Cash>(`/cash?${new URLSearchParams({ ...(r.from ? { from: r.from } : {}), ...(r.to ? { to: r.to } : {}), offset: String(offset), ...(expenses ? { kind: 'expense' } : {}) })}`);
  const d = q.data;
  return <>
    <PageHead title={expenses ? 'Expenses' : 'Cashbook'}>{!expenses && <><Link href="/app/deleted?tab=cash" className={btn('plain')}>Deleted</Link><Link href="/app/closing" className={btn('plain')}>Daily closing</Link></>}{!expenses && <Button tone="got" onClick={() => setOpen('IN')}>Money in</Button>}<Button tone="gave" onClick={() => setOpen('OUT')}>{expenses ? 'Add expense' : 'Money out'}</Button></PageHead>
    <Load q={q}>{d && <>
      {!expenses && <Figures className="mb-6" rows={[['Cash in hand', rupees(d.cashInHandPaise)], ['Online balance', rupees(d.onlineBalancePaise)]]} />}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-3"><Range from={r.from} to={r.to} set={(from, to) => { setR({ from, to }); setOffset(0); }} /><p className="flex gap-5 tabular-nums">{!expenses && <span>In <b className="money text-got">{rupees(d.cashInPaise + d.onlineInPaise)}</b></span>}<span>{expenses ? 'Spent' : 'Out'} <b className="money text-gave">{rupees(d.cashOutPaise + d.onlineOutPaise)}</b></span></p></div>
      {d.rows.length ? <table className="w-full table-fixed tabular-nums"><thead><tr className="text-left text-sm text-muted"><th className="px-2 py-2 font-medium">Details</th>{!expenses && <th className="w-[27%] border-r-2 border-body px-3 text-right font-medium sm:w-[22%]">In</th>}<th className="w-[27%] px-3 text-right font-medium sm:w-[22%]">{expenses ? 'Amount' : 'Out'}</th></tr></thead><tbody>{d.rows.map((e) => <tr key={e.id} className="align-top hover:bg-paper/60 [&>td]:border-t [&>td]:border-line"><td className="px-2"><button type="button" onClick={() => setOpen(e)} className="w-full cursor-pointer py-2.5 text-left"><span className="block font-medium">{e.category ?? (e.direction === 'IN' ? 'Money in' : 'Money out')}</span><span className="block text-sm break-words text-muted">{[niceDay(e.entryDate), e.mode === 'CASH' ? 'cash' : 'online', e.note, e.fileId && 'receipt'].filter(Boolean).join(', ')}</span></button></td>{!expenses && <td className="money !border-r-2 !border-r-body px-3 py-2.5 text-right text-[17px] text-got">{e.direction === 'IN' && rupees(e.amountPaise)}</td>}<td className="money px-3 py-2.5 text-right text-[17px] text-gave">{e.direction === 'OUT' && rupees(e.amountPaise)}</td></tr>)}</tbody></table>
        : <Empty title="No entries in this period">{expenses ? 'Add rent, electricity, transport and other costs. They also go into your cashbook and profit report.' : 'Payments on bills and khata entries marked cash or online come here by themselves.'}</Empty>}
      <div className="mt-3 flex gap-2">{offset > 0 && <Button small tone="plain" onClick={() => setOffset(offset - 50)}>Newer</Button>}{d.rows.length === 50 && <Button small tone="plain" onClick={() => setOffset(offset + 50)}>Older</Button>}</div></>}</Load>
    {(open === 'IN' || open === 'OUT') && <Dialog title={open === 'IN' ? 'Money in' : expenses ? 'Add expense' : 'Money out'} onClose={() => setOpen(null)}><CashForm direction={open} expenses={expenses} done={() => setOpen(null)} /></Dialog>}
    {open && typeof open === 'object' && <CashView e={open} expenses={expenses} close={() => setOpen(null)} />}
  </>;
}
function CashView({ e, expenses, close }: { e: CashEntry; expenses: boolean; close: () => void }) {
  const [edit, setEdit] = useState(false);
  const del = useSave<void>((_, call) => call('DELETE', `/cash/${e.id}`), { say: 'Entry deleted', then: close });
  if (edit) return <Dialog title="Change entry" onClose={close}><CashForm direction={e.direction} entry={e} expenses={expenses} done={close} /></Dialog>;
  return <Dialog side title={e.category ?? 'Cashbook entry'} onClose={close}><p className={cx('figure text-[42px]', e.direction === 'IN' ? 'text-got' : 'text-gave')}>{rupees(e.amountPaise)}</p><p className="my-3 text-muted">{[niceDay(e.entryDate), e.mode === 'CASH' ? 'cash' : 'online', e.note].filter(Boolean).join(', ')}</p>{e.fileId && <Picture id={e.fileId} alt="Receipt" className="mb-4 max-h-72 rounded-md border border-line" />}{e.source === 'MANUAL' ? <div className="flex gap-2"><Button tone="plain" onClick={() => setEdit(true)}>Change</Button><Button tone="danger" busy={del.isPending} onClick={() => del.mutate()}>Delete</Button></div> : e.source === 'CLOSING' ? <p>This is the difference found at a daily closing. <Link href={`/app/closing?day=${e.entryDate}`} className="font-medium text-petrol underline">Open that day</Link></p> : <p>This came from a {e.source === 'BILL' ? 'bill' : e.source === 'STAFF' ? 'staff payment' : 'khata entry'}. Change it there and it changes here.</p>}</Dialog>;
}
function CashForm({ direction, entry, expenses, done }: { direction: 'IN' | 'OUT'; entry?: CashEntry; expenses: boolean; done: () => void }) {
  const clientId = useClientId();
  const [amount, setAmount] = useState(fromPaise(entry?.amountPaise)); const [category, setCat] = useState(entry?.category ?? ''); const [note, setNote] = useState(entry?.note ?? ''); const [entryDate, setDate] = useState(entry?.entryDate ?? today()); const [mode, setMode] = useState<'CASH' | 'ONLINE'>(entry?.mode ?? 'CASH');
  const photo = usePhoto(entry?.fileId);
  const paise = toPaise(amount);
  const save = useSave<void>(async (_, call) => call(entry ? 'PATCH' : 'POST', entry ? `/cash/${entry.id}` : '/cash', { ...(entry ? {} : { clientId }), direction, amountPaise: paise, category, note, entryDate, mode, fileId: await photo.upload() }), { say: 'Entry saved', then: done });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (paise) save.mutate(); }}><Field label="Amount" error={amount && !paise ? 'Enter an amount like 250' : null}><AmountInput big autoFocus required value={amount} onChange={(e) => setAmount(e.target.value)} /></Field><Choice label="Paid by" value={mode} onChange={setMode} options={[['CASH', 'Cash'], ['ONLINE', 'Online']]} /><Field label="Category" hint={direction === 'OUT' && !expenses ? 'Owner withdrawal, bank deposit and loan repayment are not counted as expenses' : undefined}><Input list="cats" maxLength={60} placeholder="Choose or type" value={category} onChange={(e) => setCat(e.target.value)} /></Field><datalist id="cats">{CATS[direction].filter((c) => !expenses || !NOT_EXPENSE.includes(c)).map((c) => <option key={c} value={c} />)}</datalist><Field label="Details"><Input maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field><Field label="Date"><DateInput required value={entryDate} onChange={(e) => setDate(e.target.value)} /></Field><Field label={entry?.fileId ? 'Replace receipt' : 'Photo of the receipt'}>{photo.input}</Field><Button type="submit" className="w-full" tone={direction === 'IN' ? 'got' : 'gave'} disabled={!paise} busy={save.isPending}>Save entry</Button></form>;
}
