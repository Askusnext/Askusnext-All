/**
 * Reads the text of an RC on this device; nothing is sent anywhere to be read.
 * Digital PDFs give their own text. Photos and scanned PDFs go through the same OCR worker as the insurance site
 * (built into public/ocr by scripts/build-reader.mjs).
 */
type Reply = { id: number; ok: true; cells: { text: string }[] } | { id: number; ok: false; error: string };

let worker: Worker | null = null;
let nextId = 1;

function readPicture(image: ImageBitmap, rotate: number): Promise<string[]> {
  worker ??= new Worker('/ocr/worker.js', { type: 'module' });
  const w = worker;
  const id = nextId++;
  return new Promise((resolve, reject) => {
    const stop = () => { clearTimeout(timer); w.removeEventListener('message', onMessage); w.removeEventListener('error', onError); };
    const fail = () => { stop(); w.terminate(); if (worker === w) worker = null; reject(new Error('RC reader failed')); };
    const onMessage = (e: MessageEvent<Reply>) => {
      if (e.data.id !== id) return;
      if (!e.data.ok) return fail();
      stop();
      resolve(e.data.cells.map((c) => c.text));
    };
    const onError = () => fail();
    const timer = setTimeout(fail, 120_000);
    w.addEventListener('message', onMessage);
    w.addEventListener('error', onError);
    w.postMessage({ id, type: 'read', image, rotate }, [image]);
  });
}

const hasPlate = (texts: string[]) => /[A-Z]{2}[\s.-]?\d{1,2}[\s.-]?[A-Z]{1,3}[\s.-]?\d{4}/i.test(texts.join(' '));

/** Reads upright first; photos are often taken sideways, so other turns are tried until a number plate shows up. */
async function readImage(source: ImageBitmap): Promise<string[]> {
  const all: string[] = [];
  for (const rotate of [0, 90, 270, 180]) {
    const texts = await readPicture(await createImageBitmap(source), rotate);
    all.push(...texts, '|');
    if (hasPlate(texts)) break;
  }
  return all;
}

async function readPdf(file: File): Promise<string[]> {
  const pdfjs = await import('pdfjs-dist');
  if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise;
    const all: string[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, 2); i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      const own = content.items.flatMap((it) => ('str' in it && it.str.trim() ? [it.str] : []));
      if (own.join('').length >= 40) { all.push(...own); continue; }
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(3, 2200 / Math.max(base.width, base.height)) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport, intent: 'print' }).promise;
      all.push(...await readImage(await createImageBitmap(canvas)));
    }
    return all;
  } finally {
    void task.destroy();
  }
}

const cache = new WeakMap<File, Promise<string[]>>();

/** Every piece of text found on the file. Rejects when it cannot be read (for example a locked PDF). */
export function readRcText(file: File): Promise<string[]> {
  let read = cache.get(file);
  if (!read) {
    read = file.type === 'application/pdf'
      ? readPdf(file)
      : createImageBitmap(file, { imageOrientation: 'from-image' }).then(readImage);
    cache.set(file, read);
    read.catch(() => cache.delete(file));
  }
  return read;
}
