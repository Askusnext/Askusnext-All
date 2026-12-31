'use client';
import { useRouter, useSearchParams } from 'next/navigation';
import { type FormEvent, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { type ApiError, api } from '@/lib/api';
import { AskApproval } from '@/lib/approval';
import { GST_RATES, STATES, UNITS, couponOff, couponShares, fromPaise, niceDay, qty, rupees, taxLine, toMilli, toPaise, today } from '@/lib/format';
import { Icon } from '@/lib/icon';
import { type ReadError, readFile, warm } from '@/lib/ocr';
import { Picture, usePhoto } from '@/lib/photo';
import { ItemPick, PartyPick, ScanButton } from '@/lib/pick';
import { useGet, useSave, useShop } from '@/lib/shop';
import { useTell } from '@/lib/tell';
import { BILL_LABEL, type Bill, type BillType, type CouponRule, type Item, type Party, type Place, type PriceList, type ReadBill } from '@/lib/types';
import { AmountInput, Button, Choice, DateInput, Dialog, Field, Input, Load, PageHead, Panel, Select, cx, useToast } from '@/lib/ui';
import { useClientId } from '../../khata/forms';

/** `auto` means the price came from the item, so a customer's price list may still change it. */
interface Line { key: number; itemId: string | null; name: string; hsn: string | null; unit: string; qty: string; price: string; discount: string; gstBps: number; taxInclusive: boolean; batches: boolean; batchNo: string; expiryDate: string; sold: string; stockMilli: number | null; base: number | null; auto: boolean; /** Read from a photo and not sure. */ doubt?: boolean; /** What the paper says, when our item has another name. */ paper?: string }
let n = 0;
const blank = (): Line => ({ key: ++n, itemId: null, name: '', hsn: null, unit: 'pcs', qty: '1', price: '', discount: '', gstBps: 0, taxInclusive: false, batches: false, batchNo: '', expiryDate: '', sold: '', stockMilli: null, base: null, auto: false });
interface Form { type: BillType; partyId: string; walkIn: string; billDate: string; dueDate: string; stateCode: string; referenceNo: string; notes: string; locationId: string; lines: Line[]; pay: 'full' | 'part' | 'none'; part: string; mode: 'CASH' | 'ONLINE'; coupon: CouponRule | null; fileId?: string; read?: Pick<ReadBill, 'supplierName' | 'supplierGstin' | 'supplierMobile' | 'totalPaise' | 'warnings'> }
const fresh = (type: BillType, partyId: string): Form => ({ type, partyId, walkIn: '', billDate: today(), dueDate: '', stateCode: '', referenceNo: '', notes: '', locationId: '', lines: [blank()], pay: 'full', part: '', mode: 'CASH', coupon: null });
const sellsIn = (t: BillType) => t === 'SALE' || t === 'SALE_RETURN' || t === 'ESTIMATE';
const fromBill = (b: Bill, edit: boolean, type: BillType): Form => ({
  ...fresh(type, b.partyId ?? ''), walkIn: b.partyId ? '' : b.partyName, notes: b.notes ?? '', locationId: b.locationId ?? '', stateCode: b.stateCode ?? '',
  ...(edit ? { billDate: b.billDate, dueDate: b.dueDate ?? '', referenceNo: b.referenceNo ?? '', fileId: b.fileId ?? undefined } : {}),
  lines: b.lines.map((l) => ({ ...blank(), itemId: l.itemId, name: l.name, hsn: l.hsn, unit: l.unit, qty: String(l.qtyMilli / 1000), price: fromPaise(l.pricePaise), discount: fromPaise(type === 'SALE_RETURN' ? l.discountPaise : l.discountPaise - (l.couponPaise ?? 0)), gstBps: l.gstBps, taxInclusive: l.taxInclusive, batches: l.trackBatches || !!l.batchNo, ...(edit && (type === 'PURCHASE' || type === 'SALE_RETURN') ? { batchNo: l.batchNo ?? '', expiryDate: l.expiryDate ?? '' } : { sold: l.batchNo ?? '' }) })),
});

/** What was read becomes an ordinary form: every value can be changed, and nothing is saved yet. */
const fromPaper = (r: ReadBill, was: Form): Form => ({
  ...was, type: 'PURCHASE', partyId: r.supplier?.id ?? was.partyId, referenceNo: r.referenceNo ?? was.referenceNo, billDate: r.billDate ?? was.billDate, dueDate: r.dueDate ?? was.dueDate, read: r,
  lines: r.lines.length ? r.lines.map((l) => ({ ...blank(), itemId: l.itemId, name: l.itemName ?? l.name, paper: l.itemName && l.itemName.toLowerCase() !== l.name.toLowerCase() ? l.name : undefined, hsn: l.hsn, unit: l.unit, qty: String(l.qtyMilli / 1000), price: fromPaise(l.pricePaise), discount: fromPaise(l.discountPaise), gstBps: l.gstBps, taxInclusive: l.taxInclusive, batches: l.trackBatches || !!l.batchNo, batchNo: l.batchNo ?? '', expiryDate: l.expiryDate ?? '', doubt: l.doubtful })) : was.lines,
});

/** Loads what the page starts from, then hands it to the form, so nothing changes under someone's hands later. */
export default function NewBill() {
  const params = useSearchParams();
  const [party, from, edit, draft] = ['party', 'from', 'edit', 'draft'].map((k) => params.get(k));
  const type = params.get('type') as BillType | null;
  const source = edit ?? from;
  const bill = useGet<Bill>(source ? `/bills/${source}` : null);
  const saved = useGet<{ id: string; data: Form }>(draft ? `/drafts/${draft}` : null);
  const who = useGet<Party>(party ? `/parties/${party}` : null);
  const wait = source ? bill : draft ? saved : party ? who : null;
  if (wait && !wait.data) return <Load q={wait}>{null}</Load>;
  const start = source ? fromBill(bill.data!, !!edit, edit ? bill.data!.type : type ?? bill.data!.type) : draft ? { ...saved.data!.data, lines: saved.data!.data.lines.map((l) => ({ ...l, key: ++n })) }
    // A link from a supplier's khata opens a purchase; one from a customer opens a sale.
    : fresh(type ?? (who.data?.type === 'SUPPLIER' ? 'PURCHASE' : 'SALE'), party ?? '');
  return <Editor key={edit ?? draft ?? from ?? `${type}${party}`} start={start} edit={edit ? bill.data! : undefined} draftId={draft} reading={params.get('read') === '1'} />;
}

function Editor({ start, edit, draftId, reading }: { start: Form; edit?: Bill; draftId: string | null; reading: boolean }) {
  const router = useRouter();
  const { shop, base, can } = useShop();
  const toast = useToast();
  const clientId = useClientId();
  const tell = useTell();
  const [f, setF] = useState(start);
  const set = (p: Partial<Form>) => setF((x) => ({ ...x, ...p }));
  const { type, partyId, billDate, lines, pay, coupon } = f;
  const photo = usePhoto(start.fileId);
  const [paper, setPaper] = useState<string | null>(null);
  const [open, setOpen] = useState(reading);
  const [asking, setAsking] = useState<{ reason: string; bill: object } | null>(null);
  const [code, setCode] = useState(edit?.couponCode ?? start.coupon?.code ?? '');
  const sells = sellsIn(type), incoming = type === 'PURCHASE' || type === 'SALE_RETURN';
  const [picked, setPicked] = useState<Party | null>(null);
  const known = useGet<Party>(partyId && picked?.id !== partyId ? `/parties/${partyId}` : null);
  const party = !partyId ? null : picked?.id === partyId ? picked : known.data?.id === partyId ? known.data : null;
  const places = useGet<Place[]>('/locations');
  const list = useGet<PriceList>(sells && party?.priceListId ? `/price-lists/${party.priceListId}` : null);
  const prices = useMemo(() => (sells && party?.priceListId && list.data?.id === party.priceListId ? new Map(list.data.items!.map((i) => [i.itemId, i.pricePaise])) : null), [sells, party?.priceListId, list.data]);
  // Choosing a customer with special prices also corrects the lines already on the bill, except prices someone typed.
  useEffect(() => { setF((x) => ({ ...x, lines: x.lines.map((l) => (l.auto && l.itemId ? { ...l, price: fromPaise(prices?.get(l.itemId) ?? l.base) } : l)) })); }, [prices]);

  const lineOf = (i: Item): Partial<Line> => { const cost = sells ? i.salePricePaise : i.purchasePricePaise; return { itemId: i.id, name: i.name, hsn: i.hsn, unit: i.unit, gstBps: i.gstBps, taxInclusive: sells && i.taxInclusive, price: fromPaise(prices?.get(i.id) ?? cost), base: cost, auto: true, batches: i.trackBatches, stockMilli: i.kind === 'PRODUCT' ? i.stockMilli : null }; };
  const change = (key: number, p: Partial<Line>) => setF((x) => ({ ...x, lines: x.lines.map((l) => (l.key === key ? { ...l, doubt: false, ...p } : l)) }));
  const setType = (t: BillType) => set({ type: t, coupon: t === 'SALE' ? coupon : null, ...(sellsIn(t) !== sells ? { partyId: '', lines: lines.map((l) => (l.itemId ? { ...blank(), qty: l.qty } : l)) } : {}) });
  const seen = useRef(lineOf);
  useEffect(() => { seen.current = lineOf; });
  const scanned = async (code: string) => {
    const [i] = await api<Item[]>('GET', `${base}/items?${new URLSearchParams({ q: code, limit: '1' })}`).catch(() => []);
    if (!i || i.barcode !== code) return toast(`No item has the barcode ${code}`, true);
    setF((x) => { const old = x.lines.find((l) => l.itemId === i.id), empty = x.lines.find((l) => !l.name); const p = seen.current(i); return { ...x, lines: old ? x.lines.map((l) => (l === old ? { ...l, qty: String((toMilli(l.qty) ?? 0) / 1000 + 1) } : l)) : empty ? x.lines.map((l) => (l === empty ? { ...l, ...p } : l)) : [...x.lines, { ...blank(), ...p }] }; });
  };

  // Goods the shop has not sold before. As items they are counted in stock from this bill on.
  const unknown = f.read ? lines.filter((l) => !l.itemId && l.name.trim() && toPaise(l.price || '0') !== null) : [];
  const addAll = useSave<void>(async (_, call) => { for (const l of unknown) { const i = await call<Item>('POST', '/items', { name: l.name.trim(), kind: 'PRODUCT', unit: l.unit || 'pcs', hsn: l.hsn, gstBps: l.gstBps, taxInclusive: false, trackBatches: !!l.batchNo, salePricePaise: 0, purchasePricePaise: toPaise(l.price || '0') }); setF((x) => ({ ...x, lines: x.lines.map((y) => (y.key === l.key ? { ...y, itemId: i.id, batches: i.trackBatches } : y)) })); } }, { say: 'Added to your items. Set their sale prices in Items.' });

  const state = f.stateCode || party?.stateCode || shop.stateCode;
  const interstate = !!(state && shop.stateCode && state !== shop.stateCode);
  const sums = useMemo(() => {
    let taxable = 0, tax = 0, ok = lines.length > 0;
    const each = new Map<number, number>();
    const good: { key: number; qtyMilli: number; pricePaise: number; discountPaise: number; gstBps: number; taxInclusive: boolean; netPaise: number; totalPaise: number }[] = [];
    for (const l of lines) {
      const qtyMilli = toMilli(l.qty), pricePaise = toPaise(l.price || '0'), discountPaise = toPaise(l.discount || '0');
      if (!l.name.trim() || !qtyMilli || pricePaise === null || discountPaise === null || discountPaise > Math.round((qtyMilli * pricePaise) / 1000)) { ok = false; continue; }
      const row = { key: l.key, qtyMilli, pricePaise, discountPaise, gstBps: l.gstBps, taxInclusive: l.taxInclusive };
      good.push({ ...row, netPaise: Math.round((qtyMilli * pricePaise) / 1000) - discountPaise, totalPaise: taxLine(row, interstate).totalPaise });
    }
    const before = good.reduce((s, l) => s + l.totalPaise, 0);
    const off = coupon && before >= coupon.minBillPaise ? couponOff(coupon, before) : 0;
    const shares = off ? couponShares(good, off) : [];
    good.forEach((l, i) => { const t = taxLine({ ...l, discountPaise: l.discountPaise + (shares[i] ?? 0) }, interstate); taxable += t.taxablePaise; tax += t.taxPaise; each.set(l.key, l.totalPaise); });
    const exact = taxable + tax, total = Math.round(exact / 100) * 100;
    return { taxable, tax, total, round: total - exact, ok, each, before, off };
  }, [lines, interstate, coupon]);
  const apply = useSave<string, CouponRule>((couponCode, call) => call('POST', '/coupons/check', { code: couponCode, partyId: partyId || undefined, totalPaise: sums.before, billId: edit?.id }), { then: (k) => { set({ coupon: k }); setCode(k.code); } });
  // A bill being changed keeps its coupon. The rule is fetched so the total follows the lines.
  const kept = useRef(edit?.couponCode ?? null);
  useEffect(() => { const c = kept.current; kept.current = null; if (c) apply.mutate(c); }, [apply]);
  const paid = type === 'ESTIMATE' ? 0 : edit ? edit.paidPaise : pay === 'full' ? sums.total : pay === 'none' ? 0 : toPaise(f.part);
  const problem = !sums.ok ? 'Every line needs a name, a quantity and a price that covers its discount.'
    : !partyId && !sells ? 'Choose a supplier.'
    : type === 'SALE' && code.trim() && !coupon ? 'Press Apply to use the coupon, or clear the box.'
    : coupon && sums.before < coupon.minBillPaise ? `The coupon ${coupon.code} needs a bill of at least ${rupees(coupon.minBillPaise)}.`
    : edit && sums.total < edit.paidPaise ? `${rupees(edit.paidPaise)} is already paid, so the total cannot be less than that.`
    : paid === null || paid > sums.total ? 'The amount paid must be between 0 and the bill total.'
    : !partyId && type !== 'ESTIMATE' && paid !== sums.total ? 'Choose a customer to leave an amount unpaid.' : null;

  const sent = useRef<object>({});
  const body = async () => (sent.current = {
    type, partyId: partyId || undefined, partyName: partyId ? undefined : f.walkIn || undefined, billDate, dueDate: f.dueDate || undefined, stateCode: f.stateCode || undefined, referenceNo: f.referenceNo, notes: f.notes, locationId: f.locationId || undefined, couponCode: coupon?.code, fileId: type === 'PURCHASE' ? await photo.upload() : f.fileId,
    ...(edit ? {} : { clientId, paidPaise: paid, mode: paid ? f.mode : undefined, draftId: draftId ?? undefined }),
    lines: lines.map((l) => ({ itemId: l.itemId, name: l.name, hsn: l.hsn, unit: l.unit, qtyMilli: toMilli(l.qty), pricePaise: toPaise(l.price || '0'), discountPaise: toPaise(l.discount || '0'), gstBps: l.gstBps, taxInclusive: l.taxInclusive, ...(incoming && l.batches && l.batchNo ? { batchNo: l.batchNo, expiryDate: l.expiryDate || undefined } : {}) })),
  });
  const save = useSave<void, Bill>(async (_, call) => call(edit ? 'PUT' : 'POST', edit ? `/bills/${edit.id}` : '/bills', await body()), { say: edit ? 'Changes saved' : 'Bill saved', then: (b) => { if (!edit && b.type === 'SALE') tell('bills', b.id); router.replace(`/app/bills/view?id=${b.id}`); }, refused: (e: ApiError) => e.code === 'APPROVAL' && (setAsking({ reason: e.message, bill: sent.current }), true) });
  const keep = useSave<void>(async (_, call) => call(draftId ? 'PUT' : 'POST', `/drafts${draftId ? `/${draftId}` : ''}`, { type, title: party?.name || f.walkIn || lines.find((l) => l.name)?.name || 'No name yet', totalPaise: sums.total, data: { ...f, fileId: await photo.upload() } }), { say: 'Draft saved', then: () => router.push('/app/bills?tab=drafts') });

  return <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (!problem) save.mutate(); }}>
    <PageHead title={edit ? `Change ${BILL_LABEL[type].toLowerCase()} ${edit.number}` : type === 'ESTIMATE' ? 'New estimate' : `New ${BILL_LABEL[type].toLowerCase()} bill`}>{type === 'PURCHASE' && !edit && <Button tone="plain" onClick={() => setOpen(true)}><Icon name="camera" />Read from a photo</Button>}{!edit && <Button tone="plain" busy={keep.isPending} disabled={!partyId && !lines.some((l) => l.name)} onClick={() => keep.mutate()}>Save as draft</Button>}</PageHead>
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
      <div className="min-w-0 space-y-6">
        {f.read && <section aria-label="What to check" className="rounded-xl bg-marigold-soft p-4"><p className="font-semibold">Check every line against the paper before you save</p><p className="text-[15px]">{lines.some((l) => l.doubt) ? 'Lines marked “Check this” were hard to read. ' : ''}Handwriting and creased paper are often read wrong.</p>{f.read.warnings.length > 0 && <ul className="mt-2 list-disc space-y-0.5 pl-5 text-[15px]">{f.read.warnings.map((w) => <li key={w}>{w}</li>)}</ul>}{unknown.length > 0 && can('items') && <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-marigold/40 pt-3"><p className="min-w-0 flex-1 basis-64 text-[15px]">{unknown.length === 1 ? 'One of these is' : `${unknown.length} of these are`} not in your items, so stock is not counted. Correct the names first, then add them.</p><Button small tone="plain" busy={addAll.isPending} onClick={() => addAll.mutate()}>Add to my items</Button></div>}</section>}
        <div className="grid grid-cols-2 gap-4 max-sm:[&>.wide]:col-span-2 lg:grid-cols-3">
          {!edit && <div className="wide"><Field label="Bill type"><Select value={type} onChange={(e) => setType(e.target.value as BillType)}>{Object.entries(BILL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field></div>}
          <div className="wide"><PartyPick optional key={String(sells)} type={sells ? 'CUSTOMER' : 'SUPPLIER'} label={sells ? 'Customer' : 'Supplier'} placeholder={sells ? 'Walk-in customer' : 'Choose supplier'} party={party} known={f.read ? { name: f.read.supplierName, mobile: f.read.supplierMobile, gstin: f.read.supplierGstin } : undefined} onPick={(p) => { setPicked(p); set({ partyId: p?.id ?? '' }); }} />{partyId && sells && <button type="button" onClick={() => set({ partyId: '' })} className="mt-1 cursor-pointer text-[15px] font-medium text-petrol underline">Change to walk-in customer</button>}</div>
          {!partyId && sells ? <div className="wide"><Field label="Name on bill"><Input placeholder="Cash sale" maxLength={120} value={f.walkIn} onChange={(e) => set({ walkIn: e.target.value })} /></Field></div> : !sells && <div className="wide"><Field label="Supplier’s bill number"><Input maxLength={40} value={f.referenceNo} onChange={(e) => set({ referenceNo: e.target.value })} /></Field></div>}
          <Field label="Bill date"><DateInput required value={billDate} onChange={(e) => set({ billDate: e.target.value })} /></Field>
          <Field label="Due date"><DateInput min={billDate} value={f.dueDate} onChange={(e) => set({ dueDate: e.target.value })} /></Field>
          <div className="wide"><Field label="Place of supply"><Select value={f.stateCode} onChange={(e) => set({ stateCode: e.target.value })}><option value="">{STATES.find(([c]) => c === (party?.stateCode || shop.stateCode))?.[1] ?? 'Same state'}</option>{STATES.map(([c, s]) => <option key={c} value={c}>{s}</option>)}</Select></Field></div>
          {!!places.data?.length && type !== 'ESTIMATE' && <div className="wide"><Field label={incoming ? 'Stock goes to' : 'Stock comes from'}><Select value={f.locationId} onChange={(e) => set({ locationId: e.target.value })}><option value="">Shop</option>{places.data.map((p) => <option translate="no" key={p.id} value={p.id}>{p.name}</option>)}</Select></Field></div>}
        </div>
        {prices && <p className="rounded-lg bg-paper px-3 py-2 text-[15px]">Using the price list {list.data!.name}.</p>}
        <div className="space-y-3">{lines.map((l, at) => { const short = type === 'SALE' && !edit && l.stockMilli !== null && (toMilli(l.qty) ?? 0) > l.stockMilli; return (
          <Panel key={l.key} aria-label={`Item ${at + 1}`} className={cx('p-4', l.doubt && '!border-marigold')}>
            {(l.doubt || l.paper) && <p className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px]">{l.doubt && <span className="rounded-md bg-marigold-soft px-2 py-0.5 font-medium">Check this</span>}{l.paper && <span className="text-muted">The paper says “{l.paper}”</span>}</p>}
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 2xl:grid-cols-[2fr_0.8fr_0.8fr_1.1fr_1fr_1fr]">
              <div className="col-span-2 md:col-span-1"><Field label="Item"><ItemPick required maxLength={160} placeholder="Type, choose or scan" sells={sells} value={l.name} onText={(name) => change(l.key, { name, ...(l.itemId ? { itemId: null, stockMilli: null, batches: false, auto: false } : {}) })} onPick={(i) => change(l.key, lineOf(i))} /></Field></div>
              <Field label="Quantity"><Input required inputMode="decimal" value={l.qty} onChange={(e) => change(l.key, { qty: e.target.value })} /></Field>
              <Field label="Unit"><Input required maxLength={12} list="units" value={l.unit} onChange={(e) => change(l.key, { unit: e.target.value })} /></Field>
              <Field label="Price"><AmountInput required value={l.price} onChange={(e) => change(l.key, { price: e.target.value, auto: false })} /></Field>
              <Field label="Discount"><AmountInput value={l.discount} onChange={(e) => change(l.key, { discount: e.target.value })} /></Field>
              <Field label="GST"><Select value={l.gstBps} onChange={(e) => change(l.key, { gstBps: Number(e.target.value) })}>{[...new Set([...GST_RATES, l.gstBps])].map((r) => <option key={r} value={r}>{r / 100}%</option>)}</Select></Field>
              {l.batches && incoming && <><Field label="Batch number" hint={type === 'SALE_RETURN' && l.sold ? `Sold from ${l.sold}` : undefined}><Input required maxLength={40} value={l.batchNo} onChange={(e) => change(l.key, { batchNo: e.target.value })} /></Field><Field label="Expiry date"><DateInput value={l.expiryDate} onChange={(e) => change(l.key, { expiryDate: e.target.value })} /></Field></>}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3"><label className="flex cursor-pointer items-center gap-2"><input type="checkbox" checked={l.taxInclusive} onChange={(e) => change(l.key, { taxInclusive: e.target.checked })} className="size-4 accent-petrol" />Price includes GST</label>
              {short && <span className="rounded-md bg-marigold-soft px-2 py-0.5 text-[15px] font-medium">Only {qty(Math.max(l.stockMilli!, 0))} {l.unit} in stock{shop.allowNegativeStock ? '' : ', so this cannot be saved'}</span>}
              <span className="flex items-center gap-4"><b className="money text-lg">{rupees(sums.each.get(l.key) ?? 0)}</b>{lines.length > 1 && <button type="button" onClick={() => set({ lines: lines.filter((x) => x.key !== l.key) })} className="cursor-pointer font-medium text-gave underline">Remove</button>}</span></div>
          </Panel>); })}</div>
        <datalist id="units">{UNITS.map((u) => <option key={u} value={u} />)}</datalist>
        <div className="flex flex-wrap gap-2"><Button tone="plain" onClick={() => set({ lines: [...lines, blank()] })}>Add another item</Button><ScanButton keep label="Scan items" onCode={scanned} /></div>
        {type === 'PURCHASE' && <div className="flex flex-wrap items-end gap-4">{!photo.picked && start.fileId && <Picture id={start.fileId} alt="Photo of the bill" className="h-20 rounded-lg border border-line object-contain" />}<div className="min-w-0 flex-1 basis-64"><Field label={start.fileId ? 'Replace the photo of the bill' : 'Photo of the bill'} hint={paper ? 'The bill you read is attached' : undefined}>{photo.input}</Field></div></div>}
        <Field label="Note on bill"><Input maxLength={500} value={f.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
      </div>
      <aside className="h-fit rounded-xl bg-paper p-5 xl:sticky xl:top-5">
        {paper && <a href={paper} target="_blank" rel="noreferrer" className="mb-4 block font-medium text-petrol underline">{/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={paper} alt="The bill you photographed" className="mb-1 max-h-72 w-full rounded-lg border border-line bg-white object-contain" />See it large</a>}
        {type === 'SALE' && (coupon ? <p className="mb-4 flex items-center justify-between gap-3 border-b border-line pb-4"><span><b className="font-semibold">{coupon.code}</b><span className="block text-[15px] text-muted">{sums.off ? `takes off ${rupees(sums.off)}` : 'takes off nothing yet'}</span></span><Button small tone="quiet" onClick={() => { set({ coupon: null }); setCode(''); }}>Remove</Button></p>
          : <div className="mb-4 flex items-end gap-2 border-b border-line pb-4"><div className="min-w-0 flex-1"><Field label="Coupon"><Input maxLength={20} className="uppercase placeholder:normal-case" placeholder="Code" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (code.trim() && sums.before) apply.mutate(code.trim()); } }} /></Field></div><Button tone="plain" disabled={!code.trim() || !sums.before || apply.isPending} onClick={() => apply.mutate(code.trim())}>Apply</Button></div>)}
        <dl className="space-y-1.5 tabular-nums">{[['Taxable amount', sums.taxable], ...(sums.tax ? (interstate ? [['IGST', sums.tax]] : [['CGST', sums.tax / 2], ['SGST', sums.tax / 2]]) : []), ...(sums.round ? [['Round off', sums.round]] : [])].map(([k, v]) => <div key={k} className="flex justify-between"><dt className="text-muted">{k}</dt><dd>{rupees(v as number)}</dd></div>)}
          <div className="flex items-baseline justify-between border-t-2 border-body pt-3"><dt className="font-semibold">Total</dt><dd className="figure text-4xl">{rupees(sums.total)}</dd></div></dl>
        {f.read?.totalPaise != null && Math.abs(f.read.totalPaise - sums.total) > 100 && <p className="mt-3 rounded-lg bg-marigold-soft px-3 py-2 text-[15px]">The paper says {rupees(f.read.totalPaise)}. Look for a line that was read wrong or missed.</p>}
        {edit ? <p className="mt-4 text-[15px] text-muted">{edit.paidPaise ? `${rupees(edit.paidPaise)} is already paid and stays as it is. ` : ''}The khata and stock are corrected when you save. The version from before is kept.</p>
          : type !== 'ESTIMATE' && <div className="mt-5 space-y-3"><Choice label="Payment" value={pay} onChange={(v) => set({ pay: v })} options={[['full', 'Fully paid'], ['part', 'Part'], ['none', 'Not paid']]} />
          {pay === 'part' && <AmountInput aria-label="Amount paid" value={f.part} onChange={(e) => set({ part: e.target.value })} />}
          {pay !== 'none' && <Choice label="Paid by" value={f.mode} onChange={(v) => set({ mode: v })} options={[['CASH', 'Cash'], ['ONLINE', 'Online']]} />}</div>}
        {problem && <p className="mt-4 text-[15px] text-muted">{problem}</p>}
        <Button type="submit" busy={save.isPending} disabled={!!problem} className="mt-4 w-full">{edit ? 'Save changes' : 'Save bill'}</Button>
        {edit?.editedAt && <p className="mt-3 text-sm text-muted">Last changed on {niceDay(edit.editedAt)}</p>}
      </aside>
    </div>
    {open && <Dialog title="Read a supplier’s bill" onClose={() => setOpen(false)}><ReadPaper take={(r, file) => { setF((x) => fromPaper(r, x)); setPicked(null); void photo.hold(file).catch(() => {}); setPaper((u) => { if (u) URL.revokeObjectURL(u); return file.type.startsWith('image/') ? URL.createObjectURL(file) : null; }); setOpen(false); }} /></Dialog>}
    {asking && <AskApproval kind={edit ? 'BILL_EDIT' : 'BILL'} reason={asking.reason} body={{ bill: asking.bill, billId: edit?.id }} close={() => setAsking(null)} />}
  </form>;
}
/** The words are read here on this device. Only the text goes to the server, which sorts it into columns. */
function ReadPaper({ take }: { take: (r: ReadBill, file: File) => void }) {
  const { base } = useShop();
  const [state, setState] = useState<ReactNode>(null);
  const [busy, setBusy] = useState(false);
  useEffect(warm, []);
  const read = async (file?: File) => {
    if (!file) return;
    setBusy(true); setState(null);
    try { const cells = await readFile(file); take(await api<ReadBill>('POST', `${base}/bills/read`, { cells }), file); }
    catch (e) { setState((e as ReadError | ApiError).message); setBusy(false); }
  };
  const pick = (label: string, extra: object, main?: boolean) => <label className={cx('flex h-13 cursor-pointer items-center justify-center gap-2 rounded-lg font-semibold focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-petrol', main ? 'bg-petrol text-white hover:bg-petrol-deep' : 'border border-line bg-white hover:bg-paper')}><Icon name={main ? 'camera' : 'file'} />{label}<input type="file" className="sr-only" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} {...extra} /></label>;
  if (busy) return <div role="status" className="py-8 text-center"><p className="wait text-lg font-semibold">Reading the bill…</p><p className="mx-auto mt-1 max-w-xs text-muted">The first time takes up to a minute, while the reader is loaded. After that it takes a few seconds.</p></div>;
  return <div className="space-y-4">{state && <p role="alert" className="rounded-lg bg-marigold-soft px-4 py-3">{state}</p>}<p>Lay the bill flat in good light and fill the whole picture with it. Printed bills are read best.</p>
    <div className="grid gap-2">{pick('Take a photo', { accept: 'image/*', capture: 'environment' }, true)}{pick('Choose a photo or PDF', { accept: 'image/*,application/pdf' })}</div><p className="text-sm text-muted">The picture is read on this device. You check everything before it is saved.</p></div>;
}
