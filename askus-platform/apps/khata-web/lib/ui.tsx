'use client';
import { type ComponentProps, type ReactNode, createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { type Tone, btn, cx } from './btn';
import { rupees, today } from './format';
import { Icon } from './icon';

export function Button({ tone = 'ink', small, busy, className, children, ...p }: ComponentProps<'button'> & { tone?: Tone; small?: boolean; busy?: boolean }) {
  return <button type="button" data-first={p.autoFocus || undefined} {...p} disabled={p.disabled || busy} className={cx(btn(tone, small), className)}>{busy ? 'Saving…' : children}</button>;
}

const box = 'w-full h-11 rounded-lg border border-line bg-white px-3 outline-none transition-colors hover:border-muted/50 focus:border-petrol focus:ring-3 focus:ring-petrol/15 placeholder:text-muted/70 aria-invalid:border-gave';
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: ReactNode }) {
  return <label className="block"><span className="mb-1.5 block text-[15px] font-medium">{label}</span>{children}{(error || hint) && <span className={cx('mt-1 block text-sm', error ? 'text-gave' : 'text-muted')}>{error || hint}</span>}</label>;
}
export const Input = ({ className, ...p }: ComponentProps<'input'>) => <input data-first={p.autoFocus || undefined} {...p} className={cx(box, className)} />;
export const Select = ({ className, ...p }: ComponentProps<'select'>) => <select {...p} className={cx(box, 'cursor-pointer pr-8', className)} />;
export const SearchInput = ({ className, ...p }: ComponentProps<'input'>) => <span className={cx('relative block', className)}><Icon name="search" className="absolute top-1/2 left-3 -translate-y-1/2 text-muted" /><Input type="search" {...p} className="pl-10" /></span>;
export const DateInput = (p: ComponentProps<'input'>) => <Input type="date" min="2000-01-01" max="2099-12-31" {...p} />;
export const Textarea = ({ className, ...p }: ComponentProps<'textarea'>) => <textarea rows={3} {...p} className={cx(box, 'h-auto py-2', className)} />;
export const Check = ({ label, hint, ...p }: ComponentProps<'input'> & { label: ReactNode; hint?: string }) => <label className={cx('flex items-start gap-3', p.disabled ? 'opacity-60' : 'cursor-pointer')}><input type="checkbox" {...p} className="mt-0.5 size-5 shrink-0 accent-petrol" /><span><span className="font-medium">{label}</span>{hint && <span className="block text-sm text-muted">{hint}</span>}</span></label>;
/** A small state word. Marigold means it is waiting for someone. */
export const Tag = ({ waits, children }: { waits?: boolean; children: ReactNode }) => <span className={cx('inline-block rounded-md px-2 py-0.5 text-sm font-medium whitespace-nowrap', waits ? 'bg-marigold-soft text-body' : 'bg-paper text-muted')}>{children}</span>;
export const Back = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => <button type="button" onClick={onClick} className="mb-2 -ml-1.5 flex cursor-pointer items-center gap-0.5 font-medium text-petrol"><Icon name="left" />{children}</button>;
/** Label and value rows. Empty values are left out. */
export const Facts = ({ rows, className }: { rows: (readonly [string, ReactNode])[]; className?: string }) => <dl className={cx('divide-y divide-line border-y border-line', className)}>{rows.filter(([, v]) => v !== null && v !== undefined && v !== '' && v !== false).map(([k, v]) => <div key={k} className="flex justify-between gap-6 py-2"><dt className="text-muted">{k}</dt><dd className="text-right font-medium break-words">{v}</dd></div>)}</dl>;
export const AmountInput = ({ className, big, ...p }: ComponentProps<'input'> & { big?: boolean }) => (
  <span className="relative block"><span className={cx('absolute left-3 top-1/2 -translate-y-1/2 text-muted', big && 'text-2xl')}>₹</span>
    <Input inputMode="decimal" autoComplete="off" placeholder="0" {...p} className={cx(big ? 'h-16 pl-9 text-3xl font-bold' : 'pl-8', 'tabular-nums', className)} /></span>
);
export function Choice<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) {
  return <div role="radiogroup" aria-label={label} className="flex rounded-lg bg-paper p-1">{options.map(([v, l]) => (
    <button key={v} type="button" role="radio" aria-checked={v === value} onClick={() => onChange(v)} className={cx('h-9 flex-1 cursor-pointer rounded-md px-3 text-[15px] font-medium whitespace-nowrap transition-colors', v === value ? 'bg-white text-body shadow-page' : 'text-muted hover:text-body')}>{l}</button>
  ))}</div>;
}
/** Filter tabs that scroll sideways on a phone. */
export function Tabs<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: [T, string][]; label: string }) {
  return <div role="tablist" aria-label={label} className="flex gap-5 overflow-x-auto overflow-y-hidden border-b border-line [scrollbar-width:none]">{options.map(([v, l]) => (
    <button key={v} type="button" role="tab" aria-selected={v === value} onClick={() => onChange(v)} className={cx('cursor-pointer border-b-2 pt-1 pb-2.5 text-[15px] font-medium whitespace-nowrap', v === value ? 'border-petrol text-petrol' : 'border-transparent text-muted hover:text-body')}>{l}</button>
  ))}</div>;
}

/** Positive: they owe the shop (red, money is out). Negative: the shop owes them (green). */
export function Balance({ paise, className }: { paise: number; className?: string }) {
  return <span className={cx('money', paise > 0 ? 'text-gave' : paise < 0 ? 'text-got' : 'text-muted', className)}>{rupees(Math.abs(paise))}</span>;
}
export const balanceWord = (paise: number) => (paise > 0 ? "You'll get" : paise < 0 ? "You'll give" : 'Settled');

/** A sheet from the bottom on phones. On a computer: a window, or with `side` a panel beside the list it came from. */
export function Dialog({ title, onClose, children, wide, side }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; side?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  // Opening it puts the cursor on the first button, so the box that should have it is asked for by name.
  useEffect(() => { const d = ref.current; if (d && !d.open) { d.showModal(); d.querySelector<HTMLElement>('[data-first]')?.focus(); } }, []);
  // Placed outside the page it belongs to: browsers do not run a form that sits inside another form.
  return createPortal(
    <dialog ref={ref} aria-labelledby={id} onCancel={(e) => { if (e.target === ref.current) { e.preventDefault(); onClose(); } }} onPointerDown={(e) => { if (e.target === ref.current) onClose(); }}
      // A form in a window that was opened from another form must not send that one as well.
      onSubmit={(e) => e.stopPropagation()}
      className={cx('mx-0 mt-auto mb-0 max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-2xl bg-white p-0 text-body shadow-pop backdrop:bg-body/45', side ? 'side sm:my-0 sm:mr-0 sm:ml-auto sm:h-dvh sm:max-h-dvh sm:max-w-md sm:rounded-none' : cx('sm:m-auto sm:w-[calc(100%-2rem)] sm:rounded-2xl', wide ? 'sm:max-w-3xl' : 'sm:max-w-md'))}>
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 bg-white px-5 pt-4 pb-2">
        <h2 id={id} className="min-w-0 truncate text-xl font-semibold">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className="-mr-2 grid size-10 shrink-0 cursor-pointer place-items-center rounded-lg text-muted hover:bg-paper hover:text-body"><Icon name="close" /></button>
      </div>
      <div className="px-5 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]">{children}</div>
    </dialog>, document.body);
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="px-6 py-14 text-center"><p className="text-lg font-semibold">{title}</p>{children && <p className="mx-auto mt-1 max-w-sm text-muted">{children}</p>}{action && <div className="mt-5">{action}</div>}</div>;
}
/** Shows loading and failure the same way everywhere. Bars stand where the rows will be, so nothing jumps. */
export function Load({ q, children }: { q: { isPending: boolean; error: Error | null; refetch: () => unknown }; children: ReactNode }) {
  if (q.isPending) return <div role="status" className="wait py-2"><span className="sr-only">Loading</span>{[60, 42, 74, 50, 66].map((w) => <div key={w} aria-hidden className="flex items-center justify-between gap-6 border-b border-line py-4"><span className="h-4 rounded bg-paper-deep" style={{ width: `${w}%` }} /><span className="h-4 w-20 rounded bg-paper-deep" /></div>)}</div>;
  if (q.error) return <div role="alert"><Empty title={typeof navigator !== 'undefined' && !navigator.onLine ? 'You are not connected to the internet' : 'This could not be loaded'} action={<Button tone="plain" onClick={() => q.refetch()}>Try again</Button>}>{q.error.message}</Empty></div>;
  return <>{children}</>;
}
export function PageHead({ title, note, children }: { title: string; note?: ReactNode; children?: ReactNode }) {
  return <div className="mb-6 flex flex-wrap items-center justify-between gap-3"><div><h1 className="text-[26px] leading-tight font-semibold">{title}</h1>{note && <p className="text-muted">{note}</p>}</div>{children && <div className="flex flex-wrap gap-2">{children}</div>}</div>;
}
export const Panel = ({ className, ...p }: ComponentProps<'section'>) => <section {...p} className={cx('rounded-xl border border-line bg-white', className)} />;
/** Totals side by side on one strip, divided by thin lines. */
export function Figures({ rows, className }: { rows: (readonly [label: string, value: ReactNode, tone?: 'gave' | 'got' | false])[]; className?: string }) {
  return <dl className={cx('grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line', rows.length === 3 ? '*:last:col-span-2 sm:grid-cols-3 sm:*:last:col-span-1' : rows.length > 3 && 'lg:grid-cols-4', className)}>{rows.map(([l, v, tone]) => <div key={l} className="bg-white px-4 py-3.5 sm:px-5"><dt className="text-[15px] text-muted">{l}</dt><dd className={cx('figure mt-1.5 text-[26px]', tone === 'gave' ? 'text-gave' : tone === 'got' && 'text-got')}>{v}</dd></div>)}</dl>;
}
export const Avatar = ({ name }: { name: string }) => <span aria-hidden className="grid size-10 shrink-0 place-items-center rounded-full bg-paper-deep font-semibold">{[...name][0]?.toUpperCase()}</span>;
export function Range({ from, to, set }: { from: string; to: string; set: (from: string, to: string) => void }) {
  return <div className="flex w-full items-center gap-2 sm:w-auto"><DateInput aria-label="From date" value={from} max={to || undefined} onChange={(e) => set(e.target.value, to)} className="sm:!w-40" /><span className="text-muted">to</span><DateInput aria-label="To date" value={to} min={from || undefined} onChange={(e) => set(from, e.target.value)} className="sm:!w-40" /></div>;
}
export const monthStart = () => `${today().slice(0, 7)}-01`;

const ToastContext = createContext<(msg: string, bad?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastContext);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [t, setT] = useState<{ msg: string; bad?: boolean; n: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  // Problems show at the top, because the button to try again is at the bottom of a dialog.
  const show = useCallback((msg: string, bad?: boolean) => setT({ msg, bad, n: Date.now() }), []);
  useEffect(() => {
    if (!t) return;
    // A popover sits above open dialogs; re-showing it moves it back to the top.
    const el = ref.current;
    if (el?.matches(':popover-open')) el.hidePopover();
    el?.showPopover();
    const id = setTimeout(() => setT(null), t.bad ? 6000 : 3000);
    return () => clearTimeout(id);
  }, [t]);
  return <ToastContext.Provider value={show}>{children}
    {t && <div ref={ref} popover="manual" role={t.bad ? 'alert' : 'status'} className={cx('fixed inset-x-0 mx-auto w-fit max-w-[90vw] rounded-lg px-5 py-3 font-medium text-white shadow-pop', t.bad ? 'top-4 bottom-auto mt-0 bg-gave' : 'top-auto bottom-24 bg-body md:bottom-8')}>{t.msg}</div>}
  </ToastContext.Provider>;
}
export { btn, cx };
