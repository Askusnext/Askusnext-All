'use client';
import { type ComponentProps, type KeyboardEvent, type ReactNode, useDeferredValue, useEffect, useId, useRef, useState } from 'react';
import { PartyForm } from '@/app/app/khata/forms';
import { api } from './api';
import { qty, rupees } from './format';
import { Icon } from './icon';
import { useGet, useShop } from './shop';
import type { Item, Party, PartyList } from './types';
import { Balance, Dialog, Field, Input, cx, useToast } from './ui';
import { at } from './site';

/** A text box with matching rows under it. With `lead`, the first match is already marked, so Enter takes it. Arrow keys and Enter work, so a bill can be typed without the mouse. */
function Combo<T extends { id: string }>({ hits, show, pick, foot, onEnter, lead, ...p }: ComponentProps<'input'> & { lead?: boolean; hits: T[]; show: (t: T) => ReactNode; pick: (t: T) => void; foot?: { label: string; run: () => void }; onEnter?: () => void }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [moved, setAt] = useState(-1);
  const at = moved < 0 && lead && hits.length ? 0 : moved;
  const count = hits.length + (foot ? 1 : 0);
  const choose = (i: number) => { setOpen(false); setAt(-1); if (i < hits.length) pick(hits[i]); else foot?.run(); };
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Enter') { e.preventDefault(); if (open && at >= 0 && at < count) choose(at); else { setOpen(false); onEnter?.(); } }
    else if (e.key === 'Escape' && open) { e.stopPropagation(); e.preventDefault(); setOpen(false); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setOpen(true); if (count) setAt((at + (e.key === 'ArrowDown' ? 1 : -1) + count) % count); }
  };
  return <span className="relative block">
    <Input {...p} role="combobox" aria-expanded={open} aria-controls={id} aria-activedescendant={at >= 0 ? `${id}-${at}` : undefined} autoComplete="off" onFocus={(e) => { setOpen(true); p.onFocus?.(e); }} onBlur={(e) => { setOpen(false); setAt(-1); p.onBlur?.(e); }} onKeyDown={key} onChange={(e) => { setOpen(true); setAt(-1); p.onChange?.(e); }} />
    {open && count > 0 && <span id={id} role="listbox" onMouseDown={(e) => e.preventDefault()} className="absolute inset-x-0 top-full z-20 mt-1 block max-h-72 min-w-64 overflow-y-auto rounded-xl border border-line bg-white p-1 shadow-pop">
      {hits.map((h, i) => <span key={h.id} id={`${id}-${i}`} role="option" aria-selected={i === at} onClick={(e) => { e.preventDefault(); choose(i); }} onPointerMove={() => i !== at && setAt(i)} className={cx('flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2', i === at && 'bg-petrol-soft')}>{show(h)}</span>)}
      {foot && <span id={`${id}-${hits.length}`} role="option" aria-selected={at === hits.length} onClick={(e) => { e.preventDefault(); choose(hits.length); }} onPointerMove={() => setAt(hits.length)} className={cx('flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 font-medium text-petrol', at === hits.length && 'bg-petrol-soft')}><Icon name="plus" />{foot.label}</span>}
    </span>}
  </span>;
}

/** Finds a customer or supplier by name or number, or adds a new one without leaving the page. */
export function PartyPick({ type, party, onPick, label, placeholder, optional, known }: { type?: Party['type']; known?: { name: string | null; mobile: string | null; gstin: string | null }; party: Party | null; onPick: (p: Party | null) => void; label: string; placeholder?: string; optional?: boolean }) {
  const [text, setText] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const term = useDeferredValue(text ?? '');
  const q = useGet<PartyList>(text !== null ? `/parties?${new URLSearchParams({ ...(type ? { type } : {}), q: term, sort: term ? 'name' : 'recent', limit: '20' })}` : null);
  const noun = type === 'SUPPLIER' ? 'supplier' : 'customer';
  return <><Field label={label}><Combo<Party> placeholder={placeholder ?? 'Name or number'} value={text ?? party?.name ?? ''} onFocus={() => setText('')} onBlur={() => setText(null)} onChange={(e) => { setText(e.target.value); if (optional && !e.target.value) onPick(null); }}
    lead={!!term && term === text && !q.isFetching} hits={q.data?.rows ?? []} pick={(p) => { onPick(p); setText(null); (document.activeElement as HTMLElement)?.blur(); }} show={(p) => <><span className="min-w-0"><span translate="no" className="block truncate font-medium">{p.name}</span>{p.mobile && <span className="block text-sm text-muted">{p.mobile}</span>}</span><Balance paise={p.balancePaise} /></>}
    foot={type ? { label: term ? `Add “${term}”` : `Add new ${noun}`, run: () => { setAdding(term); setText(null); } } : undefined} /></Field>
    {type && !party && known?.name && <button type="button" onClick={() => setAdding(known.name)} className="mt-1 cursor-pointer text-left text-[15px] font-medium text-petrol underline">Add {known.name} as a new {noun}</button>}
    {adding !== null && type && <Dialog title={`Add ${noun}`} onClose={() => setAdding(null)}><PartyForm type={type} name={adding} known={adding === known?.name ? known : undefined} done={(p) => { setAdding(null); onPick(p); }} /></Dialog>}</>;
}

/** Names a bill line. A code typed by a USB or Bluetooth scanner ends with Enter and picks its item at once. */
export function ItemPick({ value, sells, onText, onPick, products, ...p }: Omit<ComponentProps<'input'>, 'onChange' | 'value'> & { value: string; sells: boolean; onText: (name: string) => void; onPick: (i: Item) => void; products?: boolean }) {
  const { base } = useShop();
  const [on, setOn] = useState(false);
  const term = useDeferredValue(value.trim());
  const q = useGet<Item[]>(on ? `/items?${new URLSearchParams({ q: term, limit: '15' })}` : null);
  const enter = async () => { const code = value.trim(); if (!code) return; const [i] = await api<Item[]>('GET', `${base}/items?${new URLSearchParams({ q: code, limit: '1' })}`).catch(() => []); if (i && (i.barcode === code || i.name.toLowerCase() === code.toLowerCase())) onPick(i); };
  return <Combo<Item> {...p} value={value} onFocus={() => setOn(true)} onBlur={() => setOn(false)} onChange={(e) => { setOn(true); onText(e.target.value); }} onEnter={enter} hits={(q.data ?? []).filter((i) => !products || i.kind === 'PRODUCT')} pick={onPick}
    show={(i) => <><span className="min-w-0"><span translate="no" className="block truncate font-medium">{i.name}</span>{i.kind === 'PRODUCT' && <span className={cx('block text-sm', i.stockMilli <= 0 ? 'text-body' : 'text-muted')}>{i.stockMilli > 0 ? `${qty(i.stockMilli)} ${i.unit} in stock` : 'Out of stock'}</span>}</span><span className="money">{rupees(sells ? i.salePricePaise : i.purchasePricePaise)}</span></>} />;
}

interface Detector { detect(v: HTMLVideoElement): Promise<{ rawValue: string }[]> }
interface DetectorClass { new (o?: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> }
const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf', 'qr_code'];
/** Chrome on Android reads barcodes by itself. Everywhere else, iPhones too, our own copy of ZXing does it (1 MB, loaded only now). */
async function detector(): Promise<Detector> {
  const own = (window as unknown as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  const has = own ? await own.getSupportedFormats().catch(() => []) : [];
  if (own && has.includes('ean_13')) return new own({ formats: FORMATS.filter((f) => has.includes(f)) });
  const zxing = await import('barcode-detector/ponyfill');
  zxing.prepareZXingModule({ overrides: { locateFile: (file: string) => at(`/scan/${file}`) } });
  return new zxing.BarcodeDetector({ formats: FORMATS as never[] }) as unknown as Detector;
}
/** Hidden only where there is no camera to use. A scanner machine or typing always works too. */
export function ScanButton({ onCode, label = 'Scan', keep }: { onCode: (code: string) => void; label?: string; keep?: boolean }) {
  const [can, setCan] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => setCan(!!navigator.mediaDevices?.getUserMedia), []);
  if (!can) return null;
  return <><button type="button" onClick={() => setOpen(true)} className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-white px-4 font-semibold hover:bg-paper"><Icon name="scan" />{label}</button>
    {open && <Dialog title="Scan a barcode" onClose={() => setOpen(false)}><Camera onCode={(c) => { onCode(c); if (!keep) setOpen(false); }} fail={() => setOpen(false)} />{keep && <p className="mt-3 text-muted">Each item you scan is added to the bill. Close this when you are done.</p>}</Dialog>}</>;
}
function Camera({ onCode, fail }: { onCode: (code: string) => void; fail: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const toast = useToast();
  const [last, setLast] = useState('');
  const act = useRef({ onCode, fail });
  useEffect(() => { act.current = { onCode, fail }; });
  useEffect(() => {
    let stream: MediaStream | undefined, timer: ReturnType<typeof setTimeout>, over = false, held = '', seenAt = 0;
    let d: Detector;
    const look = async () => {
      if (over) return;
      const [hit] = video.current && video.current.readyState >= 2 ? await d.detect(video.current).catch(() => []) : [];
      // A packet counts once, however long it is held there. To count another, take it away and show it again.
      const again = hit && (hit.rawValue !== held || Date.now() - seenAt > 1000);
      if (hit) { held = hit.rawValue; seenAt = Date.now(); }
      if (again && !over) { setLast(held); navigator.vibrate?.(60); act.current.onCode(held); }
      timer = setTimeout(look, 200);
    };
    const stop = (say: string) => { if (over) return; toast(say, true); act.current.fail(); };
    navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } }).then(async (s) => {
      stream = s;
      if (over) return s.getTracks().forEach((t) => t.stop());
      video.current!.srcObject = s; await video.current!.play();
      d = await detector();
      void look();
    }).catch((e: Error) => stop(e.name === 'NotFoundError' ? 'This device has no camera. Type the number, or use a scanner.' : e.name === 'NotAllowedError' ? 'Allow the camera in your browser settings to scan.' : 'The camera could not be started. Type the number instead.'));
    return () => { over = true; clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [toast]);
  return <><video ref={video} muted playsInline className="aspect-square w-full rounded-xl bg-body object-cover" /><p aria-live="polite" className="mt-2 min-h-6 text-center font-medium">{last}</p></>;
}
