'use client';
import { type FormEvent, useState } from 'react';
import { fromPaise, niceDay, rupees, toPaise, today } from '@/lib/format';
import { useGet, useSave } from '@/lib/shop';
import type { Coupon } from '@/lib/types';
import { AmountInput, Button, Check, Choice, DateInput, Dialog, Empty, Field, Input, Load, Tag } from '@/lib/ui';

const short = (d: string) => niceDay(d, { day: 'numeric', month: 'short' });
const gives = (k: Coupon) => (k.percentBps ? `${k.percentBps / 100}% off${k.maxPaise ? `, up to ${rupees(k.maxPaise)}` : ''}` : `${rupees(k.amountPaise!)} off`);
const state = (k: Coupon): [string, boolean] => !k.active ? ['Stopped', false] : k.endsOn && k.endsOn < today() ? ['Ended', false] : k.startsOn && k.startsOn > today() ? [`From ${short(k.startsOn)}`, false] : k.maxUses && k.usedCount >= k.maxUses ? ['Used up', false] : ['Working', true];
export function Coupons() {
  const [open, setOpen] = useState<Coupon | 'new' | null>(null);
  const q = useGet<Coupon[]>('/coupons');
  return <Load q={q}>{q.data?.length ? <><ul className="mb-5 border-b border-line">{q.data.map((k) => { const [word, on] = state(k); return <li key={k.id} className="border-t border-line"><button type="button" onClick={() => setOpen(k)} className="flex w-full cursor-pointer flex-wrap items-center gap-x-4 gap-y-1 px-1 py-3 text-left hover:bg-paper/60"><span className="min-w-0 flex-1 basis-56"><b className="block font-semibold">{k.code}</b><span className="block text-sm text-muted">{[gives(k), k.minBillPaise && `on ${rupees(k.minBillPaise)} or more`, k.endsOn && `until ${short(k.endsOn)}`, k.online && 'online too'].filter(Boolean).join(', ')}</span></span><span className="text-right text-sm text-muted">Used {k.usedCount}{k.maxUses ? ` of ${k.maxUses}` : ''} {k.usedCount === 1 && !k.maxUses ? 'time' : 'times'}{k.givenPaise > 0 && <span className="block">{rupees(k.givenPaise)} given</span>}</span><span className={on ? 'rounded-md bg-got-soft px-2 py-0.5 text-sm font-medium text-got' : ''}>{on ? word : <Tag>{word}</Tag>}</span></button></li>; })}</ul><Button onClick={() => setOpen('new')}>Add coupon</Button></>
    : <Empty title="No coupons yet" action={<Button onClick={() => setOpen('new')}>Add coupon</Button>}>Give a code that takes something off a sale bill, at the counter or in your online shop.</Empty>}
    {open && <Dialog title={open === 'new' ? 'New coupon' : open.code} onClose={() => setOpen(null)}><CouponForm k={open === 'new' ? undefined : open} done={() => setOpen(null)} /></Dialog>}</Load>;
}
function CouponForm({ k, done }: { k?: Coupon; done: () => void }) {
  const [kind, setKind] = useState<'percent' | 'amount'>(k?.amountPaise ? 'amount' : 'percent');
  const [v, setV] = useState({ code: k?.code ?? '', off: k ? String((k.percentBps ?? k.amountPaise!) / 100) : '', max: fromPaise(k?.maxPaise), min: fromPaise(k?.minBillPaise), startsOn: k?.startsOn ?? '', endsOn: k?.endsOn ?? '', uses: k?.maxUses ? String(k.maxUses) : '', each: k?.perCustomerUses ? String(k.perCustomerUses) : '' });
  const [online, setOnline] = useState(k?.online ?? false); const [active, setActive] = useState(k?.active ?? true);
  const set = (key: keyof typeof v) => ({ value: v[key], onChange: (e: { target: { value: string } }) => setV({ ...v, [key]: e.target.value }) });
  // Percent and rupees both have two decimals, and are both kept as hundredths.
  const off = toPaise(v.off), max = v.max ? toPaise(v.max) : null, min = toPaise(v.min || '0');
  const count = (s: string) => (s ? (/^\d{1,6}$/.test(s) && Number(s) > 0 ? Number(s) : NaN) : null);
  const bad = !off || (kind === 'percent' && off > 10000) || (!!v.max && !max) || min === null || Number.isNaN(count(v.uses)) || Number.isNaN(count(v.each));
  const save = useSave<void>((_, call) => call(k ? 'PUT' : 'POST', `/coupons${k ? `/${k.id}` : ''}`, { code: v.code, percentBps: kind === 'percent' ? off : null, amountPaise: kind === 'amount' ? off : null, maxPaise: kind === 'percent' ? max : null, minBillPaise: min, startsOn: v.startsOn || null, endsOn: v.endsOn || null, maxUses: count(v.uses), perCustomerUses: count(v.each), online, active }), { say: 'Coupon saved', then: done });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (!bad) save.mutate(); }}>
    <Field label="Code" hint="Letters and digits. This is what the customer says or types."><Input required autoFocus={!k} maxLength={20} pattern="[A-Za-z0-9]{3,20}" title="3 to 20 letters or digits, no spaces" placeholder="DIWALI10" className="uppercase placeholder:normal-case" {...set('code')} /></Field>
    <Choice label="It takes off" value={kind} onChange={setKind} options={[['percent', 'A percentage'], ['amount', 'An amount']]} />
    <div className="grid grid-cols-2 gap-4">{kind === 'percent' ? <><Field label="Takes off, in %" error={v.off && (!off || off > 10000) ? 'From 0.01 to 100' : null}><Input required inputMode="decimal" {...set('off')} /></Field><Field label="But not more than"><AmountInput placeholder="No limit" {...set('max')} /></Field></> : <Field label="Takes off"><AmountInput required {...set('off')} /></Field>}
      <Field label="On bills of at least"><AmountInput placeholder="Any" {...set('min')} /></Field></div>
    <div className="grid grid-cols-2 gap-4"><Field label="First day"><DateInput {...set('startsOn')} /></Field><Field label="Last day"><DateInput min={v.startsOn || '2000-01-01'} {...set('endsOn')} /></Field><Field label="Times in all" error={Number.isNaN(count(v.uses)) ? 'Enter a number' : null}><Input inputMode="numeric" placeholder="No limit" {...set('uses')} /></Field><Field label="Times for each customer" error={Number.isNaN(count(v.each)) ? 'Enter a number' : null}><Input inputMode="numeric" placeholder="No limit" {...set('each')} /></Field></div>
    <Check label="Buyers can use it in my online shop" checked={online} onChange={(e) => setOnline(e.target.checked)} />
    {k && <Check label="Working" hint="Turn off to stop it. Bills that used it stay as they are." checked={active} onChange={(e) => setActive(e.target.checked)} />}
    <Button type="submit" className="w-full" disabled={bad} busy={save.isPending}>Save coupon</Button></form>;
}
