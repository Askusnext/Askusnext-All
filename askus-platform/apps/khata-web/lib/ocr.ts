/**
 * Reads the words on a bill on this person's own device, so it costs nothing and needs no outside service.
 *  - A PDF made by a computer has its words built in: pdf.js takes them out exactly.
 *  - A photo, or a PDF that is only a picture, is read by PaddleOCR in a background worker (workers/ocr.ts).
 * Every piece of text keeps its place on the page. The server works out from the places which number belongs to which column.
 */
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';
import { at } from './site';

export interface Cell { text: string; x: number; y: number; w: number; h: number }
export class ReadError extends Error {}
type Turn = 0 | 90 | 180 | 270;
/** Messages to and from the worker. */
export type WorkerRequest = { id: number; type: 'warm' } | { id: number; type: 'read'; image: ImageBitmap; rotate: Turn };
export type WorkerReply = { id: number; ok: true; cells: Cell[]; confidence: number } | { id: number; ok: false; error: string };

let worker: Worker | null = null, nextId = 1;
const waiting = new Map<number, (r: WorkerReply) => void>();
function getWorker() {
  if (!worker) {
    worker = new Worker(at('/ocr/worker.js'), { type: 'module' });
    worker.onmessage = (e: MessageEvent<WorkerReply>) => { waiting.get(e.data.id)?.(e.data); waiting.delete(e.data.id); };
    worker.onerror = () => { waiting.forEach((done, id) => done({ id, ok: false, error: 'The reader stopped' })); waiting.clear(); worker?.terminate(); worker = null; };
  }
  return worker;
}
/** Has a time limit, so a stuck download never leaves someone waiting for ever. */
function ask(req: Omit<Extract<WorkerRequest, { type: 'read' }>, 'id'> | { type: 'warm' }, transfer: Transferable[] = []) {
  return new Promise<WorkerReply>((resolve) => {
    const id = nextId++;
    const timer = setTimeout(() => { waiting.delete(id); worker?.terminate(); worker = null; resolve({ id, ok: false, error: 'It took too long' }); }, 120_000);
    waiting.set(id, (r) => { clearTimeout(timer); resolve(r); });
    getWorker().postMessage({ ...req, id }, transfer);
  });
}

/** Loads the reader while the person is still choosing the photo. */
export const warm = () => void ask({ type: 'warm' });

const words = (cells: Cell[]) => cells.reduce((n, c) => n + (c.w > c.h ? (c.text.match(/[\p{L}\d]/gu)?.length ?? 0) : 0), 0);
/** Photos are often taken sideways. Upright text sits in wide boxes and is read with more certainty than text on its side or head. */
async function readPicture(image: ImageBitmap): Promise<Cell[]> {
  let best: { cells: Cell[]; score: number } | null = null;
  for (const rotate of [0, 90, 270, 180] as Turn[]) {
    const copy = await createImageBitmap(image);
    const r = await ask({ type: 'read', image: copy, rotate }, [copy]);
    if (!r.ok) throw new ReadError(`This photo could not be read. ${r.error}.`);
    const score = words(r.cells) * r.confidence ** 2;
    if (!best || score > best.score) best = { cells: r.cells, score };
    if (rotate === 0 && r.confidence > 0.85 && words(r.cells) > 60) break;
  }
  return best!.cells;
}

async function openPdf(file: File) {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = at('/scan/pdf.worker.min.mjs');
  // Scripts inside a PDF are never run.
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), enableXfa: false });
  try { return { doc: await task.promise, close: () => void task.destroy() }; } catch (e) {
    void task.destroy();
    throw new ReadError((e as { name?: string }).name === 'PasswordException' ? 'This PDF has a password. Save a copy without it, or take a photo of the bill.' : 'This PDF could not be opened.');
  }
}
async function textOf(page: PDFPageProxy): Promise<Cell[]> {
  const view = page.getViewport({ scale: 1 });
  const cells: Cell[] = [];
  for (const it of (await page.getTextContent()).items) {
    if (!('str' in it) || !it.str.trim()) continue;
    const [a, b, c, d, e, f] = it.transform as number[];
    if (Math.abs(b) > Math.abs(a)) continue; // text up the margin
    const h = Math.hypot(c, d) || it.height || 10, [x, y] = view.convertToViewportPoint(e, f);
    cells.push({ text: it.str, x, y: y - h, w: it.width || it.str.length * h * 0.5, h });
  }
  return cells;
}
async function draw(page: PDFPageProxy) {
  const base = page.getViewport({ scale: 1 });
  const viewport = page.getViewport({ scale: Math.min(3, 2200 / Math.max(base.width, base.height)) });
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.ceil(viewport.width), height: Math.ceil(viewport.height) });
  const canvasContext = canvas.getContext('2d')!;
  canvasContext.fillStyle = '#fff'; canvasContext.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas, canvasContext, viewport, intent: 'print' }).promise;
  return createImageBitmap(canvas);
}
async function readPdf(doc: PDFDocumentProxy): Promise<Cell[]> {
  const all: Cell[] = [];
  let top = 0;
  const add = (cells: Cell[]) => { all.push(...cells.map((c) => ({ ...c, y: c.y + top }))); top += Math.max(0, ...cells.map((c) => c.y + c.h)) + 40; };
  const pages = await Promise.all(Array.from({ length: Math.min(doc.numPages, 5) }, (_, i) => doc.getPage(i + 1)));
  for (const p of pages) add(await textOf(p));
  if (words(all) >= 40) return all;
  all.length = 0; top = 0;
  for (const p of pages.slice(0, 3)) { const img = await draw(p); try { add(await readPicture(img)); } finally { img.close(); } }
  return all;
}

/** Every piece of text on the bill with its place. Throws a ReadError that can be shown as it is. */
export async function readFile(file: File): Promise<Cell[]> {
  let cells: Cell[];
  if (file.type === 'application/pdf') {
    const { doc, close } = await openPdf(file);
    try { cells = await readPdf(doc); } finally { close(); }
  } else {
    const image = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new ReadError('That file is not a photo that can be opened here.'); });
    try { cells = await readPicture(image); } finally { image.close(); }
  }
  if (words(cells) < 15) throw new ReadError('No words could be read. Lay the bill flat, go closer, and take the photo in good light.');
  const n = (v: number) => Math.round(v * 10) / 10;
  return cells.slice(0, 1500).map((c) => ({ text: c.text.slice(0, 300), x: n(c.x), y: n(c.y), w: n(c.w), h: n(c.h) }));
}
