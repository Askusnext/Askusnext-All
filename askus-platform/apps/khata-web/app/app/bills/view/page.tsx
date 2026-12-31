'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { type FormEvent, useState } from 'react';
import { download } from '@/lib/api';
import { AskApproval } from '@/lib/approval';
import { when } from '@/lib/bell';
import { niceDay, qty, rupees, toPaise, today } from '@/lib/format';
import { Icon } from '@/lib/icon';
import { Menu } from '@/lib/menu';
import { PayLinkForm, usePayLinks } from '@/lib/pay-link';
import { Picture } from '@/lib/photo';
import { PrintDialog } from '@/lib/print';
import { useGet, useSave, useShop } from '@/lib/shop';
import { useTell } from '@/lib/tell';
import { BILL_LABEL, type Bill } from '@/lib/types';
import { AmountInput, Button, Empty, Choice, DateInput, Dialog, Field, Load, PageHead, btn, useToast } from '@/lib/ui';
import { useClientId } from '../../khata/forms';
import { MonthlyForm } from '../monthly';

/** The same day of the next month that is still to come, or the last day of a shorter one. */
function nextMonth(day: string) {
  let [y, m] = day.split('-').map(Number);
  const d = Number(day.slice(8));
  for (;;) {
    if (++m > 12) { m = 1; y++; }
    const next = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(d, new Date(Date.UTC(y, m, 0)).getUTCDate())).padStart(2, '0')}`;
    if (next >= today()) return next;
  }
}

export default function BillView() {
  const id = useSearchParams().get('id') ?? '';
  const { base, can } = useShop();
  const toast = useToast();
  const [open, setOpen] = useState<'pay' | 'link' | 'cancel' | 'past' | 'print' | 'repeat' | null>(null);
  const links = usePayLinks();
  const tell = useTell();
  const q = useGet<Bill>(`/bills/${id}`);
  const cancel = useSave<void>((_, call) => call('POST', `/bills/${id}/cancel`), { say: 'Bill cancelled', then: () => setOpen(null) });
  const b = q.data;
  const left = b ? b.totalPaise - b.paidPaise : 0;
  return <Load q={q}>{b && <div className="max-w-4xl">
    <PageHead title={`${BILL_LABEL[b.type]} ${b.number}`}>
      {!b.cancelledAt && b.type !== 'ESTIMATE' && <Button onClick={() => tell('bills', id, true)}><Icon name="send" />Send</Button>}
      <Button tone="plain" onClick={() => setOpen('print')}><Icon name="print" />Print</Button>
      <Button tone="plain" onClick={() => download(`${base}/bills/${id}/pdf`).catch((e) => toast(e.message, true))}>Download PDF</Button>
      {b.type === 'ESTIMATE' && <Link href={`/app/bills/new?type=SALE&from=${id}`} className={btn('plain')}>Turn into sale bill</Link>}
      <Menu rows={[!b.cancelledAt && !b.purchaseOrderId && { label: 'Change', href: `/app/bills/new?edit=${id}` }, b.type !== 'ESTIMATE' && { label: 'Copy', href: `/app/bills/new?type=${b.type}&from=${id}` },
        b.type === 'SALE' && !b.cancelledAt && { label: 'Return items', href: `/app/bills/new?type=SALE_RETURN&from=${id}` }, b.type === 'SALE' && !b.cancelledAt && !!b.partyId && can('bills') && { label: 'Repeat every month', run: () => setOpen('repeat') }, !b.cancelledAt && { label: 'Cancel bill', danger: true, run: () => setOpen('cancel') }]} />
    </PageHead>
    {b.cancelledAt && <p className="mb-4 rounded-lg bg-paper px-4 py-3 font-medium">Cancelled on {niceDay(b.cancelledAt)}. It no longer counts in the khata, stock or cashbook.</p>}
    <div className="mb-6 flex flex-wrap justify-between gap-4"><div><p className="text-xl font-semibold">{b.partyId ? <Link translate="no" className="underline decoration-line underline-offset-4" href={`/app/khata?id=${b.partyId}`}>{b.partyName}</Link> : b.partyName}</p><p className="text-muted">{[b.partyMobile, b.partyGstin && `GSTIN ${b.partyGstin}`, b.referenceNo && `Their bill ${b.referenceNo}`].filter(Boolean).join(', ')}</p></div><p className="text-muted sm:text-right">{niceDay(b.billDate)}{b.dueDate && <><br />Due {niceDay(b.dueDate)}</>}{b.locationName && <><br />Stock at {b.locationName}</>}{b.editedAt && <><br /><button type="button" onClick={() => setOpen('past')} className="cursor-pointer font-medium text-petrol underline">Changed on {niceDay(b.editedAt)}</button></>}</p></div>
    {b.purchaseOrderId && can('orders') && <p className="mb-4"><Link href={`/app/orders?id=${b.purchaseOrderId}`} className="font-medium text-petrol underline">Open its purchase order</Link></p>}
    <div className="overflow-x-auto rounded-xl border border-line"><table className="w-full min-w-xl tabular-nums"><thead><tr className="bg-paper text-left text-sm text-muted">{['Item', 'Quantity', 'Price', 'Discount', 'GST', 'Amount'].map((h, i) => <th key={h} className={`px-4 py-2 font-medium ${i ? 'text-right' : ''}`}>{h}</th>)}</tr></thead>
      <tbody>{b.lines.map((l, i) => <tr key={i} className="border-t border-line"><td translate="no" className="px-4 py-2.5 font-medium">{l.name}{l.hsn && <span className="block text-sm font-normal text-muted">HSN {l.hsn}</span>}{l.batchNo && <span className="block text-sm font-normal text-muted">Batch {l.batchNo}{l.expiryDate && `, expires ${niceDay(l.expiryDate)}`}</span>}</td><td className="px-4 text-right">{qty(l.qtyMilli)} {l.unit}</td><td className="px-4 text-right">{rupees(l.pricePaise)}</td><td className="px-4 text-right">{l.discountPaise ? rupees(l.discountPaise) : ''}</td><td className="px-4 text-right">{l.gstBps / 100}%</td><td className="px-4 text-right font-semibold">{rupees(l.totalPaise)}</td></tr>)}</tbody></table></div>
    <div className="mt-6 grid grid-cols-1 gap-8 sm:grid-cols-2">
      <div>{b.payments.length > 0 && <><h2 className="mb-1 font-semibold">Payments</h2><ul>{b.payments.map((p) => <li key={p.id} className="flex justify-between border-t border-line py-2"><span>{niceDay(p.entryDate)}, {p.mode === 'CASH' ? 'cash' : 'online'}</span><b className="tabular-nums">{rupees(p.amountPaise)}</b></li>)}</ul></>}{b.notes && <p className="mt-4 text-muted">{b.notes}</p>}{b.fileId && <div className="mt-5"><h2 className="mb-2 font-semibold">The bill on paper</h2><Picture id={b.fileId} alt="Photo of the bill" className="max-h-64 rounded-xl border border-line object-contain" /></div>}</div>
      <dl className="space-y-1.5 tabular-nums">{b.couponCode && <div className="flex justify-between gap-4"><dt className="text-muted">Coupon {b.couponCode}, in the discounts above</dt><dd>{rupees(b.couponPaise)}</dd></div>}{([['Taxable amount', b.taxablePaise], ['IGST', b.igstPaise], ['CGST', b.cgstPaise], ['SGST', b.sgstPaise], ['Round off', b.roundOffPaise]] as const).filter(([k, v]) => v || k === 'Taxable amount').map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-muted">{k}</dt><dd>{rupees(v)}</dd></div>)}
        <div className="flex justify-between items-baseline border-t-2 border-body pt-3 font-semibold"><dt>Total</dt><dd className="figure text-3xl">{rupees(b.totalPaise)}</dd></div>
        {b.type !== 'ESTIMATE' && !b.cancelledAt && <><div className="flex justify-between"><dt className="text-muted">Paid</dt><dd>{rupees(b.paidPaise)}</dd></div>{left > 0 && <><div className="flex justify-between font-bold text-gave"><dt>Left to pay</dt><dd>{rupees(left)}</dd></div><Button className="mt-2 w-full" onClick={() => setOpen('pay')}>Record payment</Button>{links && b.type === 'SALE' && b.partyId && <Button tone="plain" className="mt-2 w-full" onClick={() => setOpen('link')}>Payment link</Button>}</>}</>}</dl>
    </div>
    {open === 'pay' && <Dialog title="Record payment" onClose={() => setOpen(null)}><Pay id={id} left={left} done={() => { setOpen(null); if (b.type === 'SALE') tell('bills', id); }} /></Dialog>}
    {open === 'link' && <Dialog title={`Payment link for ${b.number}`} onClose={() => setOpen(null)}><PayLinkForm billId={id} max={left} /></Dialog>}
    {open === 'print' && <PrintDialog billId={id} close={() => setOpen(null)} />}
    {open === 'repeat' && <Dialog title="Repeat every month" onClose={() => setOpen(null)}><MonthlyForm billId={id} first={nextMonth(b.billDate)} done={() => setOpen(null)} /></Dialog>}
    {open === 'past' && <Dialog title="Earlier versions" onClose={() => setOpen(null)}><Past id={id} /></Dialog>}
    {open === 'cancel' && !can('bills') && <AskApproval kind="BILL_CANCEL" reason={`Cancelling ${b.number} needs approval. When it is approved, its amount, payments and stock are taken back.`} body={{ billId: id }} close={() => setOpen(null)} />}
    {open === 'cancel' && can('bills') && <Dialog title={`Cancel ${b.number}?`} onClose={() => setOpen(null)}><p className="mb-4">The bill stays on record as cancelled. Its amount, payments and stock are taken back. This cannot be undone.</p><div className="flex gap-2"><Button tone="gave" busy={cancel.isPending} onClick={() => cancel.mutate()}>Cancel bill</Button><Button tone="plain" onClick={() => setOpen(null)}>Keep bill</Button></div></Dialog>}
  </div>}</Load>;
}
function Past({ id }: { id: string }) {
  const q = useGet<{ id: string; snapshot: Bill; createdAt: string; byName: string | null }[]>(`/bills/${id}/revisions`);
  return <Load q={q}>{q.data?.length ? <ul className="space-y-6">{q.data.map((r) => <li key={r.id}><p className="font-medium">Until {when(r.createdAt)}, changed by {r.byName ?? 'someone'}</p><p translate="no" className="text-sm text-muted">{r.snapshot.partyName}, dated {niceDay(r.snapshot.billDate)}</p>
    <ul className="mt-2 border-y border-line tabular-nums">{r.snapshot.lines.map((l, i) => <li key={i} className="flex justify-between gap-3 py-1.5"><span translate="no">{l.name}, {qty(l.qtyMilli)} {l.unit}</span><span>{rupees(l.totalPaise)}</span></li>)}</ul><p className="mt-2 flex justify-between font-semibold"><span>Total</span><span className="money">{rupees(r.snapshot.totalPaise)}</span></p></li>)}</ul> : <Empty title="No earlier versions" />}</Load>;
}
function Pay({ id, left, done }: { id: string; left: number; done: () => void }) {
  const clientId = useClientId();
  const [amount, setAmount] = useState(String(left / 100));
  const [mode, setMode] = useState<'CASH' | 'ONLINE'>('CASH');
  const [entryDate, setDate] = useState(today());
  const paise = toPaise(amount);
  const ok = !!paise && paise <= left;
  const save = useSave<void>((_, call) => call('POST', `/bills/${id}/payments`, { clientId, amountPaise: paise, mode, entryDate }), { say: 'Payment recorded', then: done });
  return <form className="space-y-4" onSubmit={(e: FormEvent) => { e.preventDefault(); if (ok) save.mutate(); }}><Field label="Amount" error={ok ? null : `Enter up to ${rupees(left)}`}><AmountInput big autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} /></Field><Choice label="Paid by" value={mode} onChange={setMode} options={[['CASH', 'Cash'], ['ONLINE', 'Online']]} /><Field label="Date"><DateInput required value={entryDate} onChange={(e) => setDate(e.target.value)} /></Field><Button type="submit" className="w-full" disabled={!ok} busy={save.isPending}>Record payment</Button></form>;
}
