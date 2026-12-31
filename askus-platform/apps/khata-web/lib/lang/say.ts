import Link from 'next/link';
import { Fragment } from 'react';
import { speaking, tr } from '.';

const SAID = ['placeholder', 'title', 'aria-label', 'alt'] as const;
/**
 * Translates the text of an element as it is made. Neighbouring pieces ("Add ", 12, " items") are read as one sentence, because
 * other languages put its words in another order. translate="no" keeps names and other things people typed as they are.
 */
export function say<P>(type: unknown, props: P): P {
  if (!speaking() || (typeof type !== 'string' && type !== Fragment && type !== Link)) return props;
  const p = props as Record<string, unknown>;
  if (p.translate === 'no' || type === 'style' || type === 'script') return props;
  let out: Record<string, unknown> | null = null;
  const put = (k: string, v: unknown) => { if (v !== p[k]) (out ??= { ...p })[k] = v; };
  for (const k of SAID) if (typeof p[k] === 'string') put(k, tr(p[k] as string));
  const c = p.children;
  if (typeof c === 'string') put('children', tr(c));
  else if (Array.isArray(c)) {
    const next: unknown[] = [...c]; let changed = false;
    for (let i = 0; i < c.length; i++) {
      if (typeof c[i] !== 'string' && typeof c[i] !== 'number') continue;
      let end = i, text = '';
      while (end < c.length && (c[end] == null || typeof c[end] === 'boolean' || typeof c[end] === 'string' || typeof c[end] === 'number')) { if (typeof c[end] === 'string' || typeof c[end] === 'number') text += c[end]; end++; }
      const said = tr(text);
      // The empty places stay, so the elements after them keep their position and what is typed in them.
      if (said !== text) { next[i] = said; for (let n = i + 1; n < end; n++) next[n] = null; changed = true; }
      i = end - 1;
    }
    if (changed) put('children', next);
  }
  return (out ?? props) as P;
}
