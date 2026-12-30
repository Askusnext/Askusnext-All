'use client';
import { useMutation } from '@tanstack/react-query';
import { type FormEvent, useState } from 'react';
import { type ApiError, api } from './api';
import { cx } from './btn';
import type { Rating } from './types';
import { Button, Field, Textarea } from './ui';

const STAR = 'm12 3.6 2.6 5.3 5.9.85-4.25 4.15 1 5.85L12 17l-5.25 2.75 1-5.85L3.5 9.75l5.9-.85z';
const One = ({ on, className }: { on: boolean; className?: string }) => <svg viewBox="0 0 24 24" aria-hidden className={cx('stroke-body', on ? 'fill-body' : 'fill-none', className)} strokeWidth={1.4} strokeLinejoin="round"><path d={STAR} /></svg>;
export const Stars = ({ n, className = 'size-4' }: { n: number; className?: string }) => <span role="img" aria-label={`${n} of 5 stars`} className="inline-flex gap-0.5">{[1, 2, 3, 4, 5].map((i) => <One key={i} on={i <= Math.round(n)} className={className} />)}</span>;
const WORD = ['', 'Bad', 'Not good', 'All right', 'Good', 'Very good'];

/** Asks a customer how it was. What they said before can be changed. */
export function RateBox({ path, shop, mine, pin }: { path: string; shop: string; mine: Rating | null; pin?: string }) {
  const [saved, setSaved] = useState(mine);
  const [edit, setEdit] = useState(!mine);
  const [stars, setStars] = useState(mine?.stars ?? 0);
  const [text, setText] = useState(mine?.text ?? '');
  const send = useMutation<Rating, ApiError>({ mutationFn: () => api('POST', path, { stars, text, ...(pin ? { pin } : {}) }), onSuccess: (r) => { setSaved(r); setEdit(false); } });
  if (saved && !edit) return <section aria-live="polite"><div className="flex items-center justify-between gap-4"><h2 className="font-semibold">You rated {shop}</h2><Button small tone="quiet" onClick={() => setEdit(true)}>Change</Button></div><p className="mt-1 flex items-center gap-2"><Stars n={saved.stars} className="size-5" />{WORD[saved.stars]}</p>{saved.text && <p className="mt-2 break-words">{saved.text}</p>}{saved.reply && <p className="mt-3 border-l-2 border-body pl-3 break-words"><span className="block text-sm text-muted">{shop} answered</span>{saved.reply}</p>}</section>;
  return <form onSubmit={(e: FormEvent) => { e.preventDefault(); if (stars) send.mutate(); }}><h2 className="font-semibold">How was it at {shop}?</h2>
    <div role="radiogroup" aria-label="Stars" className="mt-2 -ml-1.5 flex items-center">{[1, 2, 3, 4, 5].map((i) => <button key={i} type="button" role="radio" aria-checked={stars === i} aria-label={`${i} ${i === 1 ? 'star' : 'stars'}, ${WORD[i]}`} onClick={() => setStars(i)} className="cursor-pointer rounded p-1.5"><One on={i <= stars} className="size-8" /></button>)}<span aria-live="polite" className="ml-2 text-muted">{WORD[stars]}</span></div>
    {stars > 0 && <div className="mt-3 space-y-3"><Field label="What should they know?" hint={`You can leave this empty. ${shop} may show it with your first name.`}><Textarea maxLength={500} value={text} onChange={(e) => setText(e.target.value)} /></Field>{send.error && <p role="alert" className="text-gave">{send.error.message}</p>}<Button type="submit" disabled={send.isPending}>{send.isPending ? 'Sending…' : 'Send rating'}</Button></div>}</form>;
}
