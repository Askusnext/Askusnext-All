'use client';
import { useEffect, useState } from 'react';
import { type ReadError, readFile, warm } from '@/lib/ocr';
import { shrink } from '@/lib/photo';

/** What the phone app calls on this page, and the line it listens on. */
declare global { interface Window { khata?: { add(part: string): void; read(type: string): void }; Khata?: { postMessage(text: string): void } } }

/**
 * Only for the phone app, which opens this page inside itself when someone reads a supplier's bill, so there is one reader to keep up.
 * The app hands over the picture in parts and gets the words back, with a smaller copy of the picture to keep. The picture never leaves the phone.
 */
export default function Reader() {
  const [text, setText] = useState('');
  useEffect(() => {
    const app = window.Khata;
    if (!app) { setText('This page belongs to the Askus Khata app. In the app, make a purchase bill and choose Read from a photo.'); return; }
    const say = (m: object) => app.postMessage(JSON.stringify(m));
    let parts: string[] = [];
    window.khata = {
      add: (part) => { parts.push(part); },
      read: async (type) => {
        const file = new File(parts.map((p) => Uint8Array.from(atob(p), (c) => c.charCodeAt(0))), 'bill', { type });
        parts = [];
        setText('Reading the bill…');
        try {
          const cells = await readFile(file);
          const small = type === 'application/pdf' ? null : new Uint8Array(await (await shrink(file, 1400, 'image/jpeg')).arrayBuffer());
          let raw = '';
          for (let i = 0; small && i < small.length; i += 8192) raw += String.fromCharCode(...small.subarray(i, i + 8192));
          say({ cells, small: small && btoa(raw) });
        } catch (e) { say({ error: (e as ReadError).message }); }
      },
    };
    setText('Getting the reader ready…');
    warm();
    say({ ready: true });
    return () => { delete window.khata; };
  }, []);
  return <main className="grid min-h-dvh place-items-center bg-white p-4 text-center"><p role="status" className="max-w-sm">{text}</p></main>;
}
