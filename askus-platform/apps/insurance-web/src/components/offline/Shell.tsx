import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { ArrowLeft, ArrowRight, Check, CheckCircle2, Clock3, Copy, Gift, Headphones, ShieldCheck, X } from 'lucide-react'
import { HELPLINE } from '../../lib/products'
import { OFFLINE_META, type OfflineType } from '../../lib/offlineConsts'
import { Button, cn } from '../../ui'

const EASE = [0.22, 1, 0.36, 1] as const

/**
 * Keeps the address bar in step with the form (#offline/car/step-2), so the page address shows where you are,
 * the browser's Back button goes to the previous step (and out of the form from step 1), and a refresh reopens the form.
 */
function useStepUrl(type: OfflineType, step: number, onJump: (i: number) => void, onClose: () => void, steps: number) {
  const cur = useRef(step)
  cur.current = step
  const cb = useRef({ onJump, onClose })
  cb.current = { onJump, onClose }
  useEffect(() => {
    const want = `#offline/${type}/step-${step + 1}`
    if (location.hash !== want) history.pushState(null, '', location.pathname + location.search + want)
  }, [type, step])
  useEffect(() => {
    const onPop = () => {
      const m = location.hash.match(new RegExp('^#offline/' + type + '/step-(\\d+)$'))
      if (!m) return cb.current.onClose()
      const n = Number(m[1]) - 1
      if (n >= 0 && n < cur.current) cb.current.onJump(n)
      else if (n !== cur.current) history.replaceState(null, '', location.pathname + location.search + `#offline/${type}/step-${cur.current + 1}`) // no skipping ahead past the checks
    }
    window.addEventListener('popstate', onPop)
    return () => {
      window.removeEventListener('popstate', onPop)
      if (location.hash.startsWith('#offline/')) history.replaceState(null, '', location.pathname + location.search)
    }
  }, [type, steps])
}

export type RailStep = { name: string; lines?: (string | boolean | undefined)[] }

/** Left card: the product photo, the promise, and a ticked timeline of the steps with what has been entered so far. */
function Rail({ type, steps, step, cashback, onJump }: { type: OfflineType; steps: RailStep[]; step: number; cashback?: string; onJump: (i: number) => void }) {
  const meta = OFFLINE_META[type]
  return (
    <aside aria-label="Your progress" className="overflow-hidden rounded-[28px] bg-[#0b1f55] text-white shadow-[0_30px_60px_-24px_rgba(11,31,85,.55)]">
      <div className="relative h-44 bg-[#14316f]">
        <img src={meta.photo} alt="" className="absolute inset-0 size-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none' }} />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0b1f55] via-[#0b1f55]/40 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[.16em] text-[#ffd36b]">Offline · arranged by our team</p>
          <h2 className="mt-1 text-[22px] font-semibold leading-tight">{meta.title}</h2>
        </div>
      </div>
      <div className="p-5 pt-4">
        <p className="text-[13px] leading-relaxed text-white/70">{meta.promise}.</p>
        <ol className="mt-5">
          {steps.map((s, i) => {
            const done = i < step, now = i === step
            const lines = (s.lines ?? []).filter(Boolean) as string[]
            return (
              <li key={s.name} className={cn('relative pl-10', i < steps.length - 1 && 'pb-6')}>
                {i < steps.length - 1 && (
                  <span aria-hidden className="absolute left-[13px] top-7 h-[calc(100%-1.25rem)] w-0.5 overflow-hidden rounded bg-white/15">
                    <motion.span className="block w-full bg-emerald-400" initial={false} animate={{ height: done ? '100%' : '0%' }} transition={{ duration: 0.6, ease: EASE }} />
                  </span>
                )}
                <motion.span aria-hidden initial={false} animate={{ scale: now ? 1.08 : 1 }}
                  className={cn('absolute left-0 top-0 grid size-7 place-items-center rounded-full ring-4 ring-[#0b1f55] transition-colors', done ? 'bg-emerald-400 text-[#06361f]' : now ? 'bg-white text-[#2f5bff]' : 'bg-white/20 text-white/70')}>
                  {done ? <Check size={15} strokeWidth={3} /> : <span className="text-xs font-bold">{i + 1}</span>}
                </motion.span>
                <button type="button" disabled={!done} onClick={() => onJump(i)} aria-current={now ? 'step' : undefined}
                  className={cn('block text-left text-[15px] leading-7', now ? 'font-semibold text-white' : done ? 'font-medium text-white hover:underline' : 'cursor-default font-medium text-white/55')}>{s.name}</button>
                {lines.length > 0 && (done || now) && <p className="mt-0.5 space-y-0.5 text-[13px] leading-snug text-white/65">{lines.map((l) => <span key={l} className="block truncate">{l}</span>)}</p>}
              </li>
            )
          })}
        </ol>
        <div className="mt-6 flex items-center gap-3 rounded-2xl bg-white/10 p-3.5 ring-1 ring-white/15">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[#ffd36b] text-[#3a2600]">{cashback ? <Gift size={19} /> : <Clock3 size={19} />}</span>
          <p className="min-w-0 text-[13px] leading-snug text-white/80">
            {cashback ? <><b className="block text-base font-semibold text-[#ffd36b]">Up to {cashback} cashback</b>Credited once your policy is confirmed</> : <><b className="block text-base font-semibold text-white">Call within 24 hours</b>With your best quotes, no obligation</>}
          </p>
        </div>
        <a href={`tel:+91${HELPLINE}`} className="mt-4 flex items-center gap-2 text-[13px] font-medium text-white/75 hover:text-white"><Headphones size={15} />Need help? Call {HELPLINE}</a>
      </div>
    </aside>
  )
}

/**
 * Full-screen frame for every offline journey. Only the middle area scrolls (the header and the action bar stay put),
 * and the scroll area is marked so the page's smooth-scroll never takes over the wheel inside it.
 */
export default function OfflineShell({ type, steps, step, onJump, onClose, cashback, title, stepIcon, error, busy, nextLabel, backDisabled, onBack, onNext, children }: {
  type: OfflineType; steps: RailStep[]; step: number; onJump: (i: number) => void; onClose: () => void; cashback?: string
  title: string; stepIcon: ReactNode; error: string | null; busy: boolean; nextLabel: string; backDisabled?: boolean; onBack?: () => void; onNext: () => void; children: ReactNode
}) {
  const dlg = useRef<HTMLDialogElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const reduce = useReducedMotion()
  useStepUrl(type, step, onJump, onClose, steps.length)
  useEffect(() => {
    const d = dlg.current!
    d.showModal()
    return () => d.close()
  }, [])
  useEffect(() => {
    scroller.current?.scrollTo({ top: 0 })
    dlg.current?.querySelector<HTMLElement>('[data-step-title]')?.focus({ preventScroll: true })
  }, [step])
  const meta = OFFLINE_META[type]
  const pct = ((step + 1) / steps.length) * 100

  return (
    <dialog ref={dlg} aria-label={`${meta.title}, offline`} onCancel={(e) => { e.preventDefault(); onClose() }}
      className="app-root pb-look m-0 hidden h-dvh max-h-none w-full max-w-none flex-col overflow-hidden rounded-none border-0 bg-[#eef2fa] p-0 text-[#0d1b3d] shadow-none [&[open]]:flex">
      <header className="relative z-20 shrink-0 border-b border-[#dfe6f3] bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-[1180px] items-center gap-3 px-4 sm:px-6">
          <span className="flex items-center gap-2.5">
            <span className="grid size-9 place-items-center rounded-xl bg-gradient-to-br from-[#2f5bff] to-[#14b8a6] text-white shadow-[0_6px_14px_-4px_rgba(47,91,255,.6)]"><ShieldCheck size={18} /></span>
            <span className="text-[15px] font-semibold tracking-tight max-sm:hidden">Askus Insurance</span>
          </span>
          <span className="hidden h-6 w-px bg-[#dfe6f3] sm:block" />
          <p className="min-w-0 flex-1 truncate text-sm font-medium text-[#55627f]">{meta.title}<span className="ml-2 text-[#9aa6c0]">· Step {step + 1} of {steps.length}</span></p>
          <a href={`tel:+91${HELPLINE}`} className="hidden h-10 items-center gap-2 rounded-full border border-[#dfe6f3] bg-white px-4 text-sm font-medium text-[#0d1b3d] hover:border-[#2f5bff] md:inline-flex"><Headphones size={15} />{HELPLINE}</a>
          <button type="button" aria-label="Close" onClick={onClose} className="grid size-10 place-items-center rounded-full border border-[#dfe6f3] bg-white text-[#55627f] hover:border-[#2f5bff] hover:text-[#0d1b3d]"><X size={19} /></button>
        </div>
        <div className="h-[3px] w-full bg-[#e3e9f5]"><motion.div className="h-full bg-gradient-to-r from-[#2f5bff] to-[#14b8a6]" initial={false} animate={{ width: `${pct}%` }} transition={{ duration: 0.6, ease: EASE }} /></div>
      </header>

      <div ref={scroller} data-lenis-prevent className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <main className="mx-auto w-full max-w-[1180px] px-4 py-6 sm:px-6 sm:py-9 lg:grid lg:grid-cols-[340px_minmax(0,1fr)] lg:items-start lg:gap-8">
          <div className="max-lg:hidden lg:sticky lg:top-4"><Rail type={type} steps={steps} step={step} cashback={cashback} onJump={onJump} /></div>
          <div className="min-w-0">
            {cashback && <p className="mb-4 flex items-center gap-2 rounded-2xl bg-gradient-to-r from-[#fff3d1] to-[#ffe7a8] px-4 py-2.5 text-[13px] font-medium text-[#5a3b00] lg:hidden"><Gift size={16} />Up to {cashback} cashback once your policy is confirmed</p>}
            <div className="overflow-hidden rounded-[28px] border border-[#dfe6f3] bg-white shadow-[0_24px_50px_-28px_rgba(13,27,61,.35)]">
              <div className="flex items-center gap-3.5 border-b border-[#e8edf7] bg-gradient-to-r from-[#f3f7ff] to-white px-5 py-4 sm:px-8">
                <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[#2f5bff] text-white shadow-[0_8px_18px_-6px_rgba(47,91,255,.7)]">{stepIcon}</span>
                <div className="min-w-0"><p className="truncate text-[17px] font-semibold text-[#0d1b3d]">{title}</p><p className="text-xs font-medium uppercase tracking-[.1em] text-[#2f5bff]">Step {step + 1} of {steps.length} · {steps[step].name}</p></div>
              </div>
              <AnimatePresence mode="wait" initial={false}>
                <motion.div key={step} initial={reduce ? false : { opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={reduce ? undefined : { opacity: 0, x: -16 }} transition={{ duration: 0.35, ease: EASE }} className="p-5 sm:p-8">
                  {children}
                </motion.div>
              </AnimatePresence>
            </div>
            <p className="mt-4 px-1 text-center text-xs text-[#7b88a6]">Final premium and insurer are confirmed by our team before anything is issued. Nothing is charged on this form.</p>
          </div>
        </main>
      </div>

      <div className="relative z-20 shrink-0 border-t border-[#dfe6f3] bg-white/95 backdrop-blur">
        <div className="mx-auto max-w-[1180px] px-4 pb-[max(.75rem,env(safe-area-inset-bottom))] pt-3 sm:px-6 lg:pl-[calc(1.5rem+340px+2rem)] lg:pr-6">
          <AnimatePresence>
            {error && (
              <motion.p key="err" role="alert" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="mb-3 flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-800">
                <X size={16} className="mt-0.5 shrink-0" />{error}
              </motion.p>
            )}
          </AnimatePresence>
          <div className="flex gap-3">
            {step > 0 && <button type="button" disabled={busy || backDisabled} onClick={onBack} className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-[#dfe6f3] bg-white px-5 text-[15px] font-medium text-[#0d1b3d] transition-colors hover:border-[#2f5bff] disabled:opacity-50"><ArrowLeft size={16} />Back</button>}
            <Button variant="primary" size="sm" loading={busy} className="h-12 flex-1 rounded-full bg-gradient-to-r from-[#2f5bff] to-[#4a74ff] text-[15px] shadow-[0_12px_24px_-10px_rgba(47,91,255,.8)] sm:ml-auto sm:flex-none sm:px-9" onClick={onNext}>
              {nextLabel}{!busy && <ArrowRight size={17} />}
            </Button>
          </div>
        </div>
      </div>
    </dialog>
  )
}

/** Shown after a successful submit. */
export function OfflineDone({ type, name, mobile, reference, cashback, onClose }: { type: OfflineType; name: string; mobile: string; reference: string; cashback?: string; onClose: () => void }) {
  const dlg = useRef<HTMLDialogElement>(null)
  const [copied, setCopied] = useState(false)
  const meta = OFFLINE_META[type]
  useEffect(() => {
    const d = dlg.current!
    d.showModal()
    return () => d.close()
  }, [])
  const first = name.trim().split(' ')[0]
  const next: [string, string][] = [
    ['Our team reviews your request', 'We check your details and documents.'],
    ['We call you with your best quotes', `Within 24 hours on ${mobile}.`],
    [type === 'health' || type === 'term' ? 'You choose, we arrange it' : 'Your policy is issued', cashback ? `You're eligible for up to ${cashback} cashback once it is confirmed.` : 'We handle the paperwork with the insurer for you.'],
  ]
  return (
    <dialog ref={dlg} aria-label="Request received" onCancel={(e) => { e.preventDefault(); onClose() }}
      className="app-root pb-look m-0 hidden h-dvh max-h-none w-full max-w-none flex-col overflow-hidden rounded-none border-0 bg-[#eef2fa] p-0 text-[#0d1b3d] shadow-none [&[open]]:flex">
      <div data-lenis-prevent className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-10 sm:py-16">
        <div className="mx-auto w-full max-w-[640px]">
          <div className="text-center">
            <motion.span initial={{ scale: 0.4, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: 'spring', stiffness: 220, damping: 14 }} className="mx-auto grid size-20 place-items-center rounded-full bg-emerald-50 text-emerald-600 ring-8 ring-emerald-50/60"><CheckCircle2 size={38} /></motion.span>
            <h1 className="mt-6 text-3xl font-semibold tracking-tight sm:text-4xl">Request received{first ? `, ${first}` : ''}</h1>
            <p className="mx-auto mt-4 max-w-lg text-lg leading-relaxed text-[#55627f]">Your offline {meta.title.toLowerCase()} request is with our team. We&apos;ll call <b className="text-[#0d1b3d]">{mobile}</b> within 24 hours.</p>
          </div>
          <div className="mt-8 flex items-center justify-between gap-4 rounded-2xl border border-[#dfe6f3] bg-white p-4 shadow-[0_14px_30px_-22px_rgba(13,27,61,.4)]">
            <div><p className="text-xs font-medium text-[#7b88a6]">Reference</p><p className="mt-0.5 font-mono text-xl font-semibold tracking-wider">{reference}</p></div>
            <Button size="sm" icon={copied ? Check : Copy} onClick={() => navigator.clipboard?.writeText(reference).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }, () => {})}>{copied ? 'Copied' : 'Copy'}</Button>
          </div>
          <section className="mt-5 rounded-2xl border border-[#dfe6f3] bg-white p-6">
            <h2 className="mb-5 text-sm font-semibold">What happens next</h2>
            <ol className="space-y-6">
              {next.map(([t, s], i) => (
                <li key={t} className="relative flex gap-4">
                  {i < next.length - 1 && <span className="absolute left-[13px] top-7 h-[calc(100%+.5rem)] w-px bg-[#dfe6f3]" />}
                  <span className={cn('relative grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold', i === 0 ? 'bg-[#2f5bff] text-white' : 'bg-[#eef2fa] text-[#55627f]')}>{i === 0 ? <Check size={14} strokeWidth={3} /> : i + 1}</span>
                  <div><p className="text-sm font-semibold">{t}</p><p className="mt-0.5 text-sm text-[#55627f]">{s}</p></div>
                </li>
              ))}
            </ol>
          </section>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:justify-center">
            <a href="/account#requests" className="inline-flex h-12 items-center justify-center rounded-full bg-gradient-to-r from-[#2f5bff] to-[#4a74ff] px-7 text-[15px] font-medium text-white shadow-[0_12px_24px_-10px_rgba(47,91,255,.8)]">Track in my account</a>
            <Button className="h-12 rounded-full px-7 text-[15px]" onClick={onClose}>Done</Button>
          </div>
        </div>
      </div>
    </dialog>
  )
}
