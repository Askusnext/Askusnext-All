'use client';
import { useEffect, useState } from 'react';
import { blob } from './api';
import { drawPdf } from './pdf';
import { useShop } from './shop';
import { Button, Choice, Dialog, useToast } from './ui';

/**
 * Small Bluetooth receipt printers. Nearly all of them take the same simple commands (ESC/POS), and a picture is the one thing
 * they all print alike: every script, the logo and the QR code come out right without the printer knowing any fonts.
 */
interface Characteristic { properties: { write: boolean; writeWithoutResponse: boolean }; writeValueWithResponse(d: BufferSource): Promise<void>; writeValueWithoutResponse(d: BufferSource): Promise<void> }
interface Service { getCharacteristics(): Promise<Characteristic[]> }
interface Device { name?: string; gatt: { connected: boolean; connect(): Promise<{ getPrimaryServices(): Promise<Service[]> }>; disconnect(): void } }
interface Bluetooth { requestDevice(o: object): Promise<Device>; getAvailability(): Promise<boolean> }
const bluetooth = () => (navigator as unknown as { bluetooth?: Bluetooth }).bluetooth;
/** The services that printer makers use. A browser lets a page talk only to services it has named. */
const SERVICES = ['000018f0-0000-1000-8000-00805f9b34fb', '0000ff00-0000-1000-8000-00805f9b34fb', '0000ffe0-0000-1000-8000-00805f9b34fb', '0000fee7-0000-1000-8000-00805f9b34fb', 'e7810a71-73ae-499d-8c15-faa9aef0c3f2', '49535343-fe7d-4ae5-8fa9-9fafd205e455'];
export type Paper = '58' | '80';
/** Printers have 8 dots in a millimetre, and print 48 mm of a 58 mm roll and 72 mm of an 80 mm one. */
const DOTS: Record<Paper, number> = { '58': 384, '80': 576 };

/** One bit for each dot, black where the page is dark. Rows go in bands, because small printers have little memory. */
export function rasterOf(px: { data: Uint8ClampedArray; width: number; height: number }): Uint8Array {
  const wide = Math.ceil(px.width / 8), out: number[] = [0x1b, 0x40];
  const dark = (x: number, y: number) => { const i = (y * px.width + x) * 4; return px.data[i] * 0.299 + px.data[i + 1] * 0.587 + px.data[i + 2] * 0.114 < 160; };
  let end = px.height;
  while (end > 1 && !Array.from({ length: px.width }, (_, x) => dark(x, end - 1)).some(Boolean)) end--; // no blank paper at the end
  for (let top = 0; top < end; top += 128) {
    const rows = Math.min(128, end - top);
    out.push(0x1d, 0x76, 0x30, 0, wide & 255, wide >> 8, rows & 255, rows >> 8);
    for (let y = top; y < top + rows; y++) for (let b = 0; b < wide; b++) { let v = 0; for (let n = 0; n < 8; n++) if (b * 8 + n < px.width && dark(b * 8 + n, y)) v |= 0x80 >> n; out.push(v); }
  }
  out.push(0x1b, 0x64, 4); // moves the paper past the edge, to tear it off
  return Uint8Array.from(out);
}

/** Kept while the page is open, so the second bill prints without choosing the printer again. */
let printer: Device | null = null;
async function sendTo(d: Device, data: Uint8Array) {
  const server = await d.gatt.connect();
  let to: Characteristic | undefined;
  for (const s of await server.getPrimaryServices()) { to = (await s.getCharacteristics()).find((c) => c.properties.writeWithoutResponse || c.properties.write); if (to) break; }
  if (!to) throw new Error('This device does not take prints. Choose the printer itself.');
  const size = to.properties.writeWithoutResponse ? 180 : 100;
  for (let i = 0; i < data.length; i += size) {
    const part = data.slice(i, i + size);
    if (to.properties.writeWithoutResponse) { await to.writeValueWithoutResponse(part); if ((i / size) % 8 === 7) await new Promise((r) => setTimeout(r, 24)); } else await to.writeValueWithResponse(part);
  }
}

/** Prints a bill. With Bluetooth on a phone or computer that has it; everywhere else through the usual print window. */
export function PrintDialog({ billId, close }: { billId: string; close: () => void }) {
  const { base } = useShop();
  const toast = useToast();
  const [paper, setPaper] = useState<Paper>('58');
  const [can, setCan] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(printer?.name ?? '');
  useEffect(() => { if (localStorage.getItem('khata_paper') === '80') setPaper('80'); void (bluetooth()?.getAvailability() ?? Promise.resolve(false)).then(setCan, () => setCan(false)); }, []);
  const slip = () => blob(`${base}/bills/${billId}/pdf?roll=${paper}`);
  const print = async (other?: boolean) => {
    setBusy(true);
    try {
      // Asked first: a browser opens its list of printers only straight after a tap.
      if (!printer || other) printer = await bluetooth()!.requestDevice({ acceptAllDevices: true, optionalServices: SERVICES });
      setName(printer.name ?? 'Printer');
      localStorage.setItem('khata_paper', paper);
      const c = await drawPdf(await slip(), Number(paper) * 8);
      await sendTo(printer, rasterOf(c.getContext('2d')!.getImageData((c.width - DOTS[paper]) / 2, 0, DOTS[paper], c.height)));
      toast('Sent to the printer'); close();
    } catch (e) {
      if ((e as Error).name === 'NotFoundError') return; // the list was closed
      printer = null; setName('');
      toast(e instanceof DOMException ? 'The printer did not answer. Check that it is on and near you, then try again.' : (e as Error).message, true);
    } finally { setBusy(false); }
  };
  const page = async (path: string) => {
    const tab = window.open('', '_blank'); // opened now, because a browser blocks it later
    try { const url = URL.createObjectURL(await blob(path)); if (tab) tab.location = url; else location.href = url; close(); } catch (e) { tab?.close(); toast((e as Error).message, true); }
  };
  return <Dialog title="Print bill" onClose={close}><div className="space-y-5">
    <div><p className="mb-1.5 text-[15px] font-medium">Width of the paper roll</p><Choice label="Width of the paper roll" value={paper} onChange={setPaper} options={[['58', '58 mm (2 inch)'], ['80', '80 mm (3 inch)']]} /></div>
    {can && <div className="space-y-2"><Button className="w-full" disabled={busy} onClick={() => print()}>{busy ? 'Printing…' : name ? 'Print again' : 'Print on a Bluetooth printer'}</Button>{name && !busy && <p className="text-center text-[15px] text-muted"><span translate="no">{name}</span> <button type="button" onClick={() => print(true)} className="cursor-pointer font-medium text-petrol underline">Use another printer</button></p>}</div>}
    <div className="grid gap-2"><Button tone="plain" disabled={busy} onClick={() => page(`${base}/bills/${billId}/pdf?roll=${paper}`)}>Open the slip to print</Button><Button tone="plain" disabled={busy} onClick={() => page(`${base}/bills/${billId}/pdf`)}>Open the full bill to print</Button></div>
    {can === false && <p className="text-sm text-muted">This browser cannot reach Bluetooth printers. Chrome on Android and on a computer can, and so can the app. A printer connected by cable or Wi-Fi works from “Open the slip to print”.</p>}
  </div></Dialog>;
}
