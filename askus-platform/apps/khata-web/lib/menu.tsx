'use client';
import Link from 'next/link';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Icon } from './icon';
import { btn, cx } from './ui';

type Row = false | null | undefined | { label: string; href?: string; run?: () => void; danger?: boolean };
/** The less used things a page can do, behind one button. */
export function Menu({ rows, label = 'More', small }: { rows: Row[]; label?: ReactNode; small?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus(); }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const all = [...box.current!.querySelectorAll<HTMLElement>('[role=menuitem]')], at = all.indexOf(document.activeElement as HTMLElement);
      all[(at + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus();
    };
    addEventListener('pointerdown', away); addEventListener('keydown', key);
    return () => { removeEventListener('pointerdown', away); removeEventListener('keydown', key); };
  }, [open]);
  const list = rows.filter((r) => !!r);
  if (!list.length) return null;
  const look = (danger?: boolean) => cx('flex h-10 w-full cursor-pointer items-center rounded-lg px-3 text-left font-medium whitespace-nowrap hover:bg-paper focus-visible:bg-petrol-soft', danger && 'text-gave');
  return <div ref={box} className="relative"><button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className={btn('plain', small)}>{label}<Icon name="down" className="size-4" /></button>
    {open && <div role="menu" className="absolute top-full right-0 z-20 mt-1 min-w-52 rounded-xl border border-line bg-white p-1 shadow-pop max-sm:right-auto max-sm:left-0">{list.map((r) => r.href
      ? <Link key={r.label} role="menuitem" href={r.href} onClick={() => setOpen(false)} className={look(r.danger)}>{r.label}</Link>
      : <button key={r.label} type="button" role="menuitem" onClick={() => { setOpen(false); r.run!(); }} className={look(r.danger)}>{r.label}</button>)}</div>}</div>;
}
