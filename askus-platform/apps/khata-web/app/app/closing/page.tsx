'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { niceDay, rupees, shiftDay, toPaise, today } from '@/lib/format';
import { Icon } from '@/lib/icon';
import { useGet, useSave } from '@/lib/shop';
import { AmountInput, Back, Button, Check, DateInput, Empty, Field, Input, Load, PageHead, cx } from '@/lib/ui';

interface Closing { dayDate: string; openingPaise: number; cashInPaise: number; cashOutPaise: number; onlineInPaise: number; onlineOutPaise: number; expectedPaise: number; closed: { expectedPaise: number; countedPaise: number; changedPaise: number; adjusted: boolean; note: string | null; byName: string | null } | null }
const gap = (p: number) => (p ? `${rupees(Math.abs(p))} ${p > 0 ? 'extra' : 'short'}` : 'Matches');
export default function ClosingPage() {
  const router = useRouter();
  const day = useSearchParams().get('day') ?? today();
  const go = (d: string) => d && router.replace(`/app/closing?day=${d}`, { scroll: false });
  const q = useGet<Closing>(`/closings/${day}`);
  const past = useGet<{ dayDate: string; expectedPaise: number; countedPaise: number; note: string | null }[]>('/closings');
  const open = useSave<void>((_, call) => call('DELETE', `/closings/${day}`), { say: 'Day opened again' });
  const d = q.data;
  return <><Back onClick={() => router.push('/app/cash')}>Cashbook</Back><PageHead title="Daily closing" note="Count the cash in the drawer and see if it matches the book." />
    <div className="mb-6 flex gap-2"><Button tone="plain" className="!px-3" aria-label="Previous day" onClick={() => go(shiftDay(day, -1))}><Icon name="left" /></Button><DateInput aria-label="Day" value={day} max={today()} onChange={(e) => go(e.target.value)} className="!w-44" /><Button tone="plain" className="!px-3" aria-label="Next day" disabled={day >= today()} onClick={() => go(shiftDay(day, 1))}><Icon name="right" /></Button></div>
    <div className="grid grid-cols-1 gap-x-12 gap-y-10 lg:grid-cols-[minmax(0,460px)_1fr]"><Load q={q}>{d && <section>
      <dl className="border-t-2 border-body text-[17px]">{([['Cash at the start', d.openingPaise], ['Cash in', d.cashInPaise], ['Cash out', -d.cashOutPaise]] as const).map(([k, v]) => <div key={k} className="flex justify-between border-b border-line py-2.5"><dt>{k}</dt><dd className="money">{v < 0 ? `− ${rupees(-v)}` : rupees(v)}</dd></div>)}
        <div className="flex items-baseline justify-between py-3"><dt className="font-semibold">Cash that should be there</dt><dd className="figure text-3xl">{rupees(d.expectedPaise)}</dd></div></dl>
      <p className="text-[15px] text-muted">Online that day: {rupees(d.onlineInPaise)} in, {rupees(d.onlineOutPaise)} out. Check it against your bank app.</p>
      {d.closed ? <div className="mt-6 rounded-xl bg-paper p-5"><p className="flex items-baseline justify-between"><span className="font-semibold">Counted</span><span className="figure text-3xl">{rupees(d.closed.countedPaise)}</span></p><p className="mt-2 font-medium">{gap(d.closed.countedPaise - d.closed.expectedPaise)}{d.closed.adjusted ? ', and written in the cashbook' : ''}</p><p className="text-[15px] text-muted">{['Closed', d.closed.byName && `by ${d.closed.byName}`].filter(Boolean).join(' ')}{d.closed.note && `. ${d.closed.note}`}</p>
        {d.closed.changedPaise !== 0 && <p className="mt-3 rounded-lg bg-marigold-soft px-3 py-2 text-[15px]">Entries of this day were changed after it was closed. The book moved by {rupees(Math.abs(d.closed.changedPaise))} {d.closed.changedPaise > 0 ? 'up' : 'down'}.</p>}<Button small tone="plain" className="mt-4" busy={open.isPending} onClick={() => open.mutate()}>Open this day again</Button></div>
        : <Count key={day} d={d} />}</section>}</Load>
      <section><h2 className="mb-2 text-lg font-semibold">Days closed</h2><Load q={past}>{past.data?.length ? <ul className="border-b border-line">{past.data.map((p) => { const diff = p.countedPaise - p.expectedPaise; return <li key={p.dayDate}><button type="button" onClick={() => go(p.dayDate)} className={cx('flex w-full cursor-pointer items-center justify-between gap-4 border-t border-line px-2 py-2.5 text-left hover:bg-paper', p.dayDate === day && 'bg-petrol-soft')}><span><span className="block font-medium">{niceDay(p.dayDate)}</span><span className={cx('text-sm', diff ? 'font-medium' : 'text-muted')}>{gap(diff)}</span></span><b className="money">{rupees(p.countedPaise)}</b></button></li>; })}</ul> : <Empty title="No day closed yet">Close each evening. A shortage is then found the same day, not at the end of the month.</Empty>}</Load></section></div></>;
}
function Count({ d }: { d: Closing }) {
  const [text, setText] = useState(''); const [note, setNote] = useState(''); const [adjust, setAdjust] = useState(true);
  const paise = text ? toPaise(text) : null;
  const diff = paise === null ? 0 : paise - d.expectedPaise;
  const save = useSave<void>((_, call) => call('POST', '/closings', { dayDate: d.dayDate, countedPaise: paise, note, adjust: adjust && diff !== 0 }), { say: 'Day closed' });
  return <form className="mt-6 space-y-4 rounded-xl bg-paper p-5" onSubmit={(e: FormEvent) => { e.preventDefault(); if (paise !== null) save.mutate(); }}>
    <Field label="Cash you counted" hint="You can add up here, like 2000+350+45" error={text && paise === null ? 'Enter an amount like 2350' : null}><AmountInput big required value={text} onChange={(e) => setText(e.target.value)} /></Field>
    {paise !== null && <p aria-live="polite" className="font-semibold">{gap(diff)}</p>}
    {diff !== 0 && paise !== null && <Check label="Write the difference in the cashbook" hint="Tomorrow then starts from the cash you really have" checked={adjust} onChange={(e) => setAdjust(e.target.checked)} />}
    <Field label="Note"><Input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    <Button type="submit" className="w-full" disabled={paise === null} busy={save.isPending}>Close {niceDay(d.dayDate, { day: 'numeric', month: 'long' })}</Button></form>;
}
