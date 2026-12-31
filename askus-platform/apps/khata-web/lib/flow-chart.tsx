'use client';
import { type KeyboardEvent, useState } from 'react';
import { niceDay, rupees } from './format';
import { cx } from './btn';

export interface Day { dayDate: string; gavePaise: number; gotPaise: number }
/** Money in stands above the line and money out hangs below it, both on one scale. */
export function FlowChart({ days, step = 'day', className }: { days: Day[]; step?: 'day' | 'week' | 'month'; className?: string }) {
  const name = (d: string) => (step === 'month' ? niceDay(d, { month: 'long', year: 'numeric' }) : step === 'week' ? `Week from ${niceDay(d, { day: 'numeric', month: 'short' })}` : niceDay(d, { weekday: 'long', day: 'numeric', month: 'short' }));
  const [at, setAt] = useState<number | null>(null);
  const up = Math.max(...days.map((d) => d.gotPaise), 0), down = Math.max(...days.map((d) => d.gavePaise), 0);
  const all = up + down || 1;
  // Neither side shrinks below a fifth, so the line never sits on the edge.
  const line = Math.min(0.8, Math.max(0.2, up / all || 0.5));
  const scale = Math.min(up ? line / up : Infinity, down ? (1 - line) / down : Infinity);
  const h = (v: number) => `${v ? Math.max(1.5, v * scale * 100) : 0}%`;
  const sum = (k: 'gavePaise' | 'gotPaise') => (at === null ? days.reduce((s, d) => s + d[k], 0) : days[at][k]);
  const key = (e: KeyboardEvent) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); setAt((i) => Math.min(days.length - 1, Math.max(0, (i ?? days.length) + (e.key === 'ArrowLeft' ? -1 : 1)))); }
  };
  return (
    <figure className={className}>
      <figcaption className="mb-4 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1"><span className="font-medium" aria-live="polite">{at === null ? `Khata entries by ${step}` : name(days[at].dayDate)}</span>
        <span className="flex flex-wrap gap-x-5 text-[15px]"><span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-got" />You got <b className="money">{rupees(sum('gotPaise'))}</b></span><span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-gave" />You gave <b className="money">{rupees(sum('gavePaise'))}</b></span></span></figcaption>
      <div tabIndex={0} role="group" aria-label="Chart of what you gave and got in the khata, credit included. Use the left and right arrow keys to read each part." onKeyDown={key} onBlur={() => setAt(null)} onPointerLeave={() => setAt(null)} className="relative flex h-48 rounded-md">
        <span aria-hidden className="absolute inset-x-0 h-0.5 -translate-y-1/2 bg-body" style={{ top: `${line * 100}%` }} />
        {days.map((d, i) => <div key={d.dayDate} aria-hidden onPointerEnter={() => setAt(i)} onPointerDown={() => setAt(i)} className={cx('relative flex-1 rounded-md', at === i && 'bg-paper')}>
          <span className="absolute left-1/2 w-3/5 max-w-6 -translate-x-1/2 rounded-t bg-got" style={{ bottom: `calc(${(1 - line) * 100}% + 3px)`, height: h(d.gotPaise) }} />
          <span className="absolute left-1/2 w-3/5 max-w-6 -translate-x-1/2 rounded-b bg-gave" style={{ top: `calc(${line * 100}% + 3px)`, height: h(d.gavePaise) }} /></div>)}
      </div>
      <div aria-hidden className="mt-2 flex justify-between text-sm text-muted"><span>{niceDay(days[0].dayDate, { day: 'numeric', month: 'short' })}</span><span>{niceDay(days[days.length - 1].dayDate, { day: 'numeric', month: 'short' })}</span></div>
      <div className="sr-only"><table><caption>What you gave and got in the khata, by {step}</caption><thead><tr><th>From</th><th>You got</th><th>You gave</th></tr></thead><tbody>{days.map((d) => <tr key={d.dayDate}><td>{niceDay(d.dayDate)}</td><td>{rupees(d.gotPaise)}</td><td>{rupees(d.gavePaise)}</td></tr>)}</tbody></table></div>
    </figure>
  );
}
