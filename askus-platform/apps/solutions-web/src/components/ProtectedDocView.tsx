import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Alert, Spin } from 'antd';

/**
 * Wraps document content for people who may only read it (Employees): no text selection, copy, cut, drag,
 * right-click, select-all, save or print from inside the viewer, and a faint watermark with the reader's name.
 * The server is the real guard (it never offers these people a download); this keeps casual copying out.
 */
export function ProtectedDocView({ locked, viewer, children }: { locked: boolean; viewer: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!locked) return undefined;
    const block = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && ['c', 'x', 'a', 's', 'p'].includes(k)) e.preventDefault();
    };
    window.addEventListener('keydown', block, true);
    return () => window.removeEventListener('keydown', block, true);
  }, [locked]);

  if (!locked) return <div className="docs-view">{children}</div>;
  const stop = (e: { preventDefault: () => void }) => e.preventDefault();
  const mark = `${viewer} · ${new Date().toLocaleDateString('en-IN')} · Askus internal`;
  return (
    <div ref={ref} className="docs-view docs-protected" onCopy={stop} onCut={stop} onContextMenu={stop} onDragStart={stop}>
      <div className="docs-watermark" aria-hidden>{Array.from({ length: 30 }, (_, i) => <span key={i}>{mark}</span>)}</div>
      {children}
    </div>
  );
}

/**
 * Draws a PDF page by page onto canvases, so there is no text to select and no browser PDF toolbar (with its
 * download and print buttons). Used for readers who may not download.
 */
export function PdfCanvas({ url }: { url: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<{ loading: boolean; error: string; pages: number }>({ loading: true, error: '', pages: 0 });

  useEffect(() => {
    let cancelled = false;
    let doc: { destroy: () => Promise<void> } | null = null;
    (async () => {
      try {
        const pdfjs = await import('pdfjs-dist');
        // The static copy in public/ (see scripts/build-reader.mjs), not a webpack-bundled import: the worker is an ES
        // module using import.meta, which breaks the production Terser minifier when webpack pulls it into a chunk.
        if (!pdfjs.GlobalWorkerOptions.workerSrc) pdfjs.GlobalWorkerOptions.workerSrc = '/pdf.worker.min.mjs';
        const task = pdfjs.getDocument({ url });
        doc = task;
        const pdf = await task.promise;
        if (cancelled) return;
        setState({ loading: false, error: '', pages: pdf.numPages });
        const target = box.current;
        if (!target) return;
        target.innerHTML = '';
        const width = Math.min(target.clientWidth || 900, 1000);
        for (let n = 1; n <= pdf.numPages && !cancelled; n += 1) {
          const page = await pdf.getPage(n);
          const base = page.getViewport({ scale: 1 });
          const scale = width / base.width;
          const ratio = window.devicePixelRatio || 1;
          const viewport = page.getViewport({ scale: scale * ratio });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          canvas.style.width = `${viewport.width / ratio}px`;
          canvas.style.height = `${viewport.height / ratio}px`;
          canvas.className = 'docs-pdf-page';
          canvas.setAttribute('aria-label', `Page ${n} of ${pdf.numPages}`);
          target.appendChild(canvas);
          await page.render({ canvas, viewport }).promise;
        }
      } catch (e) {
        if (!cancelled) setState({ loading: false, error: e instanceof Error ? e.message : 'Could not show this PDF', pages: 0 });
      }
    })();
    return () => {
      cancelled = true;
      void doc?.destroy();
    };
  }, [url]);

  return (
    <div>
      {state.loading && <div style={{ padding: 48, textAlign: 'center' }}><Spin /></div>}
      {state.error && <Alert type="error" showIcon message="Could not show this PDF" description={state.error} />}
      <div ref={box} className="docs-pdf" />
    </div>
  );
}
