'use client';
import Link from 'next/link';
import { type FormEvent, useEffect, useState } from 'react';
import { apiBlob } from '@/lib/api';
import { drawPdf, pngOf, saveFile, shareFile } from '@/lib/pdf';
import { useGet, useSave, useShop } from '@/lib/shop';
import { Button, Field, Input, Load, PageHead, Select, cx, useToast } from '@/lib/ui';
import { COLORS } from '../settings/bill-look';

type Design = 'PLAIN' | 'BAND' | 'FULL' | 'TOP' | 'CORNER' | 'FRAME' | 'STRIPE' | 'PAPER';
const DESIGNS: [Design, string][] = [['PLAIN', 'Plain'], ['BAND', 'Side band'], ['FULL', 'Full colour'], ['TOP', 'Top band'], ['CORNER', 'Corner'], ['FRAME', 'Frame'], ['STRIPE', 'Bottom line'], ['PAPER', 'Warm paper']];
interface Card { design: Design; color: string; person: string | null; role: string | null; tagline: string | null; qr: 'NONE' | 'UPI' | 'CONTACT' }
interface Saved { card: Card; saved: boolean; hasUpi: boolean; hasLogo: boolean; missing: string[] }

export default function CardPage() {
  const q = useGet<Saved>('/card');
  const { shop } = useShop();
  return <div className="max-w-5xl"><PageHead title="Business card" note="Send it on WhatsApp, or print ten on one sheet." /><Load q={q}>{q.data && <Maker key={shop.id} start={q.data} />}</Load></div>;
}
function Maker({ start }: { start: Saved }) {
  const { shop, base, can } = useShop();
  const toast = useToast();
  const [k, setK] = useState(start.card);
  const [seen, setSeen] = useState<{ url: string; file: Blob } | null>(null);
  const [busy, setBusy] = useState('');
  const set = (p: Partial<Card>) => setK((x) => ({ ...x, ...p }));
  const wish = JSON.stringify(k);
  // The picture is the real card, drawn by the server, so what is seen is what is printed.
  useEffect(() => {
    let gone = false;
    const t = setTimeout(async () => {
      try { const c = await drawPdf(await apiBlob('POST', `${base}/card/pdf`, JSON.parse(wish)), 1080); const file = await pngOf(c); if (!gone) setSeen((old) => { if (old) URL.revokeObjectURL(old.url); return { url: URL.createObjectURL(file), file }; }); }
      catch (e) { if (!gone) toast((e as Error).message, true); }
    }, 350);
    return () => { gone = true; clearTimeout(t); };
  }, [wish, base, toast]);
  const save = useSave<void>((_, call) => call('PUT', '/card', k), { say: 'Card saved' });
  const name = `${shop.name.replace(/[\\/:*?"<>|]/g, ' ').trim()} card`;
  const run = async (what: string, work: () => Promise<void>) => { setBusy(what); try { await work(); } catch (e) { toast((e as Error).message, true); } finally { setBusy(''); } };
  const pdf = (sheet: boolean) => run(sheet ? 'sheet' : 'pdf', async () => saveFile(await apiBlob('POST', `${base}/card/pdf`, { ...k, sheet }), `${name}${sheet ? 's to print' : ''}.pdf`));
  const share = () => run('share', async () => { const f = new File([seen!.file], `${name}.png`, { type: 'image/png' }); if (!(await shareFile(f))) saveFile(f, f.name); });
  const text = (f: 'person' | 'role' | 'tagline') => ({ value: k[f] ?? '', onChange: (e: { target: { value: string } }) => set({ [f]: e.target.value || null }) });
  return <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_340px]">
    <div><div className="rounded-2xl bg-paper p-4 sm:p-8">{seen
      // eslint-disable-next-line @next/next/no-img-element
      ? <img src={seen.url} alt={`Business card of ${shop.name}`} className="mx-auto aspect-[90/54] w-full max-w-lg rounded-lg bg-white shadow-page" /> : <div role="status" className="wait mx-auto aspect-[90/54] w-full max-w-lg rounded-lg bg-white"><span className="sr-only">Loading</span></div>}</div>
      <div className="mt-4 flex flex-wrap gap-2"><Button disabled={!seen || !!busy} onClick={share}>Share picture</Button><Button tone="plain" disabled={!!busy} onClick={() => pdf(false)}>Card as PDF</Button><Button tone="plain" disabled={!!busy} onClick={() => pdf(true)}>Sheet of 10 to print</Button></div>
      {start.missing.length > 0 && <p className="mt-4 rounded-lg bg-marigold-soft px-4 py-3 text-[15px]">{start.missing.length === 2 ? 'Your mobile number and address are not on the card yet.' : start.missing[0] === 'address' ? 'Your address is not on the card yet.' : 'Your mobile number is not on the card yet.'} {can('shop') && <Link href="/app/settings?tab=shop" className="font-medium text-petrol underline">Add them in Shop details</Link>}</p>}
    </div>
    <form className="space-y-5" onSubmit={(e: FormEvent) => { e.preventDefault(); save.mutate(); }}>
      <fieldset><legend className="mb-1.5 text-[15px] font-medium">Design</legend><div className="grid grid-cols-2 gap-2">{DESIGNS.map(([d, label]) => <label key={d} className={cx('cursor-pointer rounded-lg border px-3 py-2 font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-petrol', k.design === d ? 'border-petrol bg-petrol-soft' : 'border-line hover:border-muted/50')}><input type="radio" name="design" className="sr-only" checked={k.design === d} onChange={() => set({ design: d })} />{label}</label>)}</div></fieldset>
      <fieldset><legend className="mb-1.5 text-[15px] font-medium">Colour</legend><div className="flex flex-wrap items-center gap-2">{COLORS.map(([c, label]) => <button key={c} type="button" aria-label={label} aria-pressed={k.color.toUpperCase() === c} onClick={() => set({ color: c })} className="size-9 cursor-pointer rounded-full border-2 border-white outline-2 outline-transparent aria-pressed:outline-body" style={{ background: c }} />)}<input type="color" aria-label="Another colour" value={k.color.toLowerCase()} onChange={(e) => set({ color: e.target.value.toUpperCase() })} className="size-9 cursor-pointer rounded-lg border border-line bg-white p-0.5" /></div></fieldset>
      <Field label="Name of the person"><Input maxLength={60} placeholder="Owner’s name" {...text('person')} /></Field>
      <Field label="What they do"><Input maxLength={60} placeholder="Owner" {...text('role')} /></Field>
      <Field label="A line about the shop"><Input maxLength={80} placeholder="Fresh milk every morning" {...text('tagline')} /></Field>
      <Field label="QR code" hint={k.qr === 'UPI' ? 'Scanning it pays the shop' : k.qr === 'CONTACT' ? 'Scanning it saves your number in their phone' : undefined}><Select value={k.qr} onChange={(e) => set({ qr: e.target.value as Card['qr'] })}><option value="NONE">None</option><option value="CONTACT">Save my contact</option>{start.hasUpi && <option value="UPI">Pay by UPI</option>}</Select></Field>
      {can('shop') && <Button type="submit" className="w-full" busy={save.isPending} disabled={start.saved && wish === JSON.stringify(start.card)}>Save card</Button>}
    </form></div>;
}
