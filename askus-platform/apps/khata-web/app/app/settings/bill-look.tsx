'use client';
import { useQueryClient } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { download } from '@/lib/api';
import { useSave, useShop } from '@/lib/shop';
import type { BillDesign } from '@/lib/types';
import { Button, Check, Input, cx, useToast } from '@/lib/ui';

const DESIGNS: [BillDesign, string, string][] = [['CLASSIC', 'Classic', 'Plain lines, easy to read and light on ink'], ['BAND', 'Colour band', 'Your shop’s name on a coloured band'], ['BOXED', 'Boxed', 'Ruled boxes, like a printed bill book'], ['ROLL', 'Receipt roll', 'For an 80 mm receipt printer']];
export const COLORS: [string, string][] = [['#0D5560', 'Petrol'], ['#1B2433', 'Ink'], ['#1D4E9E', 'Blue'], ['#7A1F3D', 'Wine'], ['#2E6B34', 'Green'], ['#B4540A', 'Copper'], ['#5B3A8C', 'Violet']];
/** White or ink, whichever reads better on this colour. The server does the same on the real bill. */
const over = (hex: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)); return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#1B2433' : '#FFFFFF'; };

export function BillLook() {
  const { shop, base } = useShop();
  const client = useQueryClient();
  const toast = useToast();
  const [design, setDesign] = useState(shop.billDesign); const [color, setColor] = useState(shop.billColor); const [signature, setSignature] = useState(shop.billSignature); const [busy, setBusy] = useState(false);
  const save = useSave<void>((_, call) => call('PATCH', '', { billDesign: design, billColor: color, billSignature: signature }), { say: 'Bill design saved', then: () => client.invalidateQueries({ queryKey: ['shops'] }) });
  const sample = async () => { setBusy(true); try { await download(`${base}/bill-sample?${new URLSearchParams({ design, color, signature: String(signature) })}`); } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); } };
  return <form className="space-y-7" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
    <fieldset><legend className="mb-3 text-lg font-semibold">Design</legend><div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4">{DESIGNS.map(([k, name, note]) => <label key={k} className="group cursor-pointer"><input type="radio" name="design" checked={design === k} onChange={() => setDesign(k)} className="peer sr-only" /><span className={cx('grid h-44 place-items-center rounded-xl border-2 bg-paper p-3 transition-colors peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-petrol', design === k ? 'border-petrol' : 'border-transparent group-hover:border-line')}><Sketch design={k} color={color} name={shop.name} signature={signature} /></span><span className="mt-2 block font-medium">{name}</span><span className="block text-sm leading-snug text-muted">{note}</span></label>)}</div></fieldset>
    <fieldset disabled={design === 'ROLL'} className="disabled:opacity-50"><legend className="mb-2 text-lg font-semibold">Colour</legend>{design === 'ROLL' ? <p className="text-muted">Receipt printers print in black only.</p> : <div className="flex flex-wrap items-center gap-2.5">{COLORS.map(([hex, name]) => <button key={hex} type="button" aria-label={name} title={name} aria-pressed={color === hex} onClick={() => setColor(hex)} style={{ background: hex }} className={cx('size-10 cursor-pointer rounded-full border-2 border-white', color === hex && 'outline-2 outline-offset-1 outline-body')} />)}<label className="ml-2 flex cursor-pointer items-center gap-2 font-medium">Another colour<Input type="color" value={color} onChange={(e) => setColor(e.target.value.toUpperCase())} className="!h-10 !w-14 cursor-pointer !p-1" /></label></div>}</fieldset>
    <Check label="Leave room for a signature" hint="A line for you to sign on, at the end of each bill" checked={signature} onChange={(e) => setSignature(e.target.checked)} />
    <div className="flex flex-wrap gap-2"><Button type="submit" busy={save.isPending}>Save design</Button><Button tone="plain" disabled={busy} onClick={sample}>{busy ? 'Preparing…' : 'Download a sample'}</Button></div>
    <p className="text-sm text-muted">Your logo, UPI QR code and terms come from Shop details. Bills you download again use the new design.</p></form>;
}
/** As many whole words as there is room for. */
const fit = (s: string, n: number) => (s.length <= n ? s : s.slice(0, n + 1).replace(/\s+\S*$/, '').slice(0, n));
/** A small drawing of the printed bill. */
function Sketch({ design, color, name, signature }: { design: BillDesign; color: string; name: string; signature: boolean }) {
  const line = (x: number, y: number, w: number, fill = '#C9C4B8', h = 2.2) => <rect x={x} y={y} width={w} height={h} rx={1} fill={fill} />;
  if (design === 'ROLL') return <svg viewBox="0 0 60 140" aria-hidden className="h-full drop-shadow-sm"><path d="M0 0h60v134l-5 6-5-6-5 6-5-6-5 6-5-6-5 6-5-6-5 6-5-6-5 6-5-6z" fill="#fff" /><text x={30} y={14} textAnchor="middle" fontSize={7} fontWeight={700} fill="#1B2433">{fit(name, 13)}</text>{line(16, 19, 28)}<path d="M5 28h50M5 82h50M5 98h50" stroke="#1B2433" strokeWidth={0.7} strokeDasharray="2 1.5" />{[0, 1, 2, 3].map((i) => <g key={i}>{line(5, 34 + i * 12, 27, '#1B2433', 1.8)}{line(43, 34 + i * 12, 12, '#1B2433', 1.8)}{line(5, 38 + i * 12, 16)}</g>)}{line(5, 88, 15, '#1B2433', 3.4)}{line(39, 88, 16, '#1B2433', 3.4)}<path d="M22 104h16v16H22z" fill="none" stroke="#1B2433" strokeWidth={1.4} strokeDasharray="3 1" /></svg>;
  const band = design === 'BAND', boxed = design === 'BOXED', ink = band ? over(color) : '#1B2433';
  return <svg viewBox="0 0 100 140" aria-hidden className="h-full drop-shadow-sm"><path d="M0 0h100v140H0z" fill="#fff" />{band && <path d="M0 0h100v29H0z" fill={color} />}
    {boxed && <path d="M7 7h86v126H7zM7 30h86M7 50h86M7 98h86M55 7v23M48 50v48M66 50v48" fill="none" stroke={color} strokeWidth={0.8} />}
    <text x={boxed ? 10 : 8} y={17} fontSize={7} fontWeight={700} fill={band ? ink : boxed ? '#1B2433' : color}>{fit(name, band ? 14 : 11)}</text>{line(boxed ? 10 : 8, 21, 30, band ? ink : '#C9C4B8', 1.8)}{line(boxed ? 60 : 68, 12, boxed ? 26 : 24, band ? ink : '#1B2433')}{line(boxed ? 60 : 74, 18, 18, band ? ink : '#C9C4B8', 1.8)}
    {line(boxed ? 10 : 8, 36, 12)}{line(boxed ? 10 : 8, 41, 34, '#1B2433')}
    {boxed ? <path d="M7.4 50.4h85.2v7H7.4z" fill="#F4F2ED" /> : <path d="M8 50h84v7H8z" fill={band ? color : '#F4F2ED'} />}{[0, 1, 2, 3].map((i) => <g key={i}>{line(10, 62 + i * 9, 26, '#1B2433', 1.8)}{line(52, 62 + i * 9, 9)}{line(76, 62 + i * 9, 14, '#1B2433', 1.8)}{!boxed && <path d={`M8 ${67 + i * 9}h84`} stroke="#E3DFD5" strokeWidth={0.6} />}</g>)}
    {band ? <path d="M54 103h38v9H54z" fill={color} /> : <path d="M54 103h38" stroke={color} strokeWidth={1.4} />}{line(57, 106.3, 11, band ? ink : '#1B2433')}{line(75, 106.3, 14, band ? ink : '#1B2433')}
    <path d="M10 104h15v15H10z" fill="none" stroke="#1B2433" strokeWidth={1.4} strokeDasharray="3 1" />{signature && <path d="M64 128h28" stroke="#5F6672" strokeWidth={0.8} />}</svg>;
}
