import { at } from './site';

/** Opens a PDF with our own copy of pdf.js, loaded only when it is needed. */
export async function openPdf(file: Blob) {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = at('/scan/pdf.worker.min.mjs');
  return pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), enableXfa: false });
}
/** Draws the first page as a picture, `width` dots wide. */
export async function drawPdf(file: Blob, width: number): Promise<HTMLCanvasElement> {
  const task = await openPdf(file);
  try {
    const page = await (await task.promise).getPage(1);
    const viewport = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width });
    const canvas = Object.assign(document.createElement('canvas'), { width, height: Math.round(viewport.height) });
    await page.render({ canvas, viewport, background: '#ffffff' }).promise;
    return canvas;
  } finally { void task.destroy(); }
}
export const pngOf = (c: HTMLCanvasElement) => new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('The picture could not be made'))), 'image/png'));
/** Hands a file to the phone's own share menu. Answers false where there is none, so the page can save it instead. */
export async function shareFile(file: File): Promise<boolean> {
  if (!navigator.canShare?.({ files: [file] })) return false;
  try { await navigator.share({ files: [file] }); } catch (e) { if ((e as Error).name !== 'AbortError') return false; }
  return true;
}
export function saveFile(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
