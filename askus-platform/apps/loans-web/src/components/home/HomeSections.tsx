import React, { useId, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion, useReducedMotion } from 'framer-motion'
import { ArrowRight, Calculator, ClipboardCheck, FileCheck2, LineChart, ShieldCheck } from 'lucide-react'

const EASE = [0.22, 1, 0.36, 1] as const
const inr = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN')

/** Fades and lifts a block in once as it scrolls into view. */
const Rise: React.FC<{ children: React.ReactNode; delay?: number; className?: string }> = ({ children, delay = 0, className }) => {
  const reduce = useReducedMotion()
  return (
    <motion.div className={className} initial={reduce ? false : { opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '0px 0px -12% 0px' }} transition={{ duration: 0.8, delay, ease: EASE }}>
      {children}
    </motion.div>
  )
}

const Eyebrow: React.FC<{ children: React.ReactNode; light?: boolean }> = ({ children, light }) => (
  <span className={`text-[11px] font-semibold uppercase tracking-[.18em] ${light ? 'text-[#ffd36b]' : 'text-[#1f6bff]'}`}>{children}</span>
)

/* ------------------------------ EMI planner ------------------------------ */
function Slider({ label, value, min, max, step, onChange, show }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; show: string }) {
  const id = useId()
  const pct = ((value - min) / (max - min)) * 100
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm text-white/70">{label}</label>
        <span className="text-base font-semibold tabular-nums text-white">{show}</span>
      </div>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))}
        className="fin-range mt-3 w-full" style={{ ['--p' as string]: `${pct}%` }} />
    </div>
  )
}

export const EmiPlanner: React.FC = () => {
  const [amount, setAmount] = useState(500000)
  const [months, setMonths] = useState(36)
  const [rate, setRate] = useState(12)
  const { emi, interest, total } = useMemo(() => {
    const r = rate / 12 / 100
    const e = r === 0 ? amount / months : (amount * r * Math.pow(1 + r, months)) / (Math.pow(1 + r, months) - 1)
    return { emi: e, total: e * months, interest: e * months - amount }
  }, [amount, months, rate])
  const principalShare = (amount / total) * 100

  return (
    <section className="bg-[#f4f7fd] py-16 font-[Poppins,sans-serif] sm:py-24" aria-labelledby="emi-title">
      <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-[0.9fr_1.1fr] lg:gap-16">
        <Rise>
          <Eyebrow>Plan first</Eyebrow>
          <h2 id="emi-title" className="mt-3 text-[34px] font-semibold leading-[1.1] tracking-[-0.02em] text-[#0b1a3a] sm:text-[44px]">
            Know your EMI <span className="font-[Roboto_Serif,serif] italic text-[#1f6bff]">before</span> you apply
          </h2>
          <p className="mt-4 max-w-md text-[15px] leading-relaxed text-slate-600">
            Move the sliders to see a monthly instalment that fits your budget. It is an estimate: the lender sets the actual rate after checking your profile.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/loans/personal-loan" className="inline-flex items-center gap-2 rounded-full bg-[#0b1a3a] px-6 py-3.5 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:bg-[#13285a]">Plan this loan <ArrowRight size={16} /></Link>
            <Link to="/calculator" className="inline-flex items-center gap-2 rounded-full border border-[#c9d8f3] bg-white px-6 py-3.5 text-sm font-semibold text-[#0b1a3a] transition hover:border-[#1f6bff]"><Calculator size={16} />Full calculator</Link>
          </div>
        </Rise>

        <Rise delay={0.1}>
          <div className="relative overflow-hidden rounded-[32px] bg-[#0b1a3a] p-6 text-white shadow-[0_40px_80px_-36px_rgba(11,26,58,.75)] sm:p-9">
            <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#1f6bff]/35 blur-3xl" />
            <div aria-hidden className="pointer-events-none absolute -bottom-28 -left-16 h-64 w-64 rounded-full bg-[#ffb020]/15 blur-3xl" />
            <div className="relative grid gap-8 sm:grid-cols-[1fr_auto] sm:items-end">
              <div>
                <p className="text-sm text-white/60">Your estimated EMI</p>
                <p className="mt-1 text-[44px] font-semibold leading-none tracking-tight tabular-nums text-[#ffd36b] sm:text-[56px]">{inr(emi)}<span className="ml-1 text-lg font-medium text-white/50">/month</span></p>
              </div>
              <dl className="grid grid-cols-2 gap-6 text-sm sm:text-right">
                <div><dt className="text-white/55">Interest</dt><dd className="mt-0.5 font-semibold tabular-nums">{inr(interest)}</dd></div>
                <div><dt className="text-white/55">Total payable</dt><dd className="mt-0.5 font-semibold tabular-nums">{inr(total)}</dd></div>
              </dl>
            </div>
            <div className="relative mt-6 flex h-2.5 overflow-hidden rounded-full bg-white/10" aria-hidden>
              <span className="h-full bg-gradient-to-r from-[#1f6bff] to-[#4a8bff] transition-[width] duration-500" style={{ width: `${principalShare}%` }} />
              <span className="h-full flex-1 bg-gradient-to-r from-[#ffb020] to-[#ffd36b]" />
            </div>
            <p className="relative mt-2 flex justify-between text-xs text-white/55"><span>Principal {Math.round(principalShare)}%</span><span>Interest {100 - Math.round(principalShare)}%</span></p>
            <div className="relative mt-8 space-y-7">
              <Slider label="Loan amount" value={amount} min={50000} max={2500000} step={10000} onChange={setAmount} show={inr(amount)} />
              <Slider label="Tenure" value={months} min={6} max={84} step={6} onChange={setMonths} show={`${months} months`} />
              <Slider label="Interest rate (yearly)" value={rate} min={8} max={26} step={0.5} onChange={setRate} show={`${rate}%`} />
            </div>
          </div>
        </Rise>
      </div>
    </section>
  )
}

/* ------------------------------ how it works ------------------------------ */
const STEPS = [
  { Icon: Calculator, title: 'Plan', text: 'Choose an amount and tenure and see the estimated EMI.' },
  { Icon: ClipboardCheck, title: 'Check readiness', text: 'Answer a few questions to see what a lender will ask for.' },
  { Icon: FileCheck2, title: 'Apply', text: 'Get your documents in order and continue to the application.' },
  { Icon: LineChart, title: 'Track', text: 'Follow your application status. The lender makes the final decision.' },
]

export const HowItWorks: React.FC = () => {
  const reduce = useReducedMotion()
  return (
  <section className="bg-white py-16 font-[Poppins,sans-serif] sm:py-24" aria-labelledby="how-title">
    <div className="mx-auto max-w-7xl px-4 sm:px-6">
      <Rise className="max-w-2xl">
        <Eyebrow>How it works</Eyebrow>
        <h2 id="how-title" className="mt-3 text-[34px] font-semibold leading-[1.1] tracking-[-0.02em] text-[#0b1a3a] sm:text-[44px]">From first question to <span className="font-[Roboto_Serif,serif] italic text-[#1f6bff]">final answer</span></h2>
      </Rise>
      <div className="relative mt-12">
      <span aria-hidden className="absolute left-0 right-0 top-7 hidden h-px bg-gradient-to-r from-transparent via-[#c9d8f3] to-transparent lg:block" />
      <ol className="relative grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
        {STEPS.map(({ Icon, title, text }, i) => (
            <motion.li key={title} className="relative list-none" initial={reduce ? false : { opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '0px 0px -12% 0px' }} transition={{ duration: 0.8, delay: i * 0.08, ease: EASE }}>
              <span className="relative grid h-14 w-14 place-items-center rounded-2xl bg-[#0b1a3a] text-[#ffd36b] shadow-[0_14px_28px_-14px_rgba(11,26,58,.9)]">
                <Icon size={22} />
                <span className="absolute -right-2 -top-2 grid h-6 w-6 place-items-center rounded-full bg-[#ffd36b] text-[11px] font-bold text-[#2a1b00] ring-4 ring-white">{i + 1}</span>
              </span>
              <h3 className="mt-5 text-lg font-semibold text-[#0b1a3a]">{title}</h3>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{text}</p>
            </motion.li>
        ))}
      </ol>
      </div>
    </div>
  </section>
  )
}

/* ------------------------------ closing call to action ------------------------------ */
export const CtaBand: React.FC = () => (
  <section className="bg-white px-4 pb-16 font-[Poppins,sans-serif] sm:px-6 sm:pb-24">
    <Rise className="mx-auto max-w-7xl">
      <div className="relative overflow-hidden rounded-[36px] bg-[#0b1a3a] px-6 py-14 text-center text-white sm:px-12 sm:py-20">
        <div aria-hidden className="pointer-events-none absolute left-1/2 top-0 h-80 w-[60rem] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#1f6bff]/40 blur-3xl" />
        <div className="relative">
          <Eyebrow light>Ready when you are</Eyebrow>
          <h2 className="mx-auto mt-4 max-w-2xl text-[32px] font-semibold leading-[1.12] tracking-[-0.02em] sm:text-[48px]">
            Your next big step, <span className="font-[Roboto_Serif,serif] italic text-[#ffd36b]">planned properly.</span>
          </h2>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <Link to="/loans/personal-loan" className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#ffd36b] to-[#ffb020] px-7 py-3.5 text-sm font-semibold text-[#2a1b00] shadow-[0_14px_30px_-10px_rgba(255,176,32,.7)] transition hover:-translate-y-0.5">Start planning <ArrowRight size={16} /></Link>
            <Link to="/cibil-check" className="inline-flex items-center gap-2 rounded-full border border-white/30 px-7 py-3.5 text-sm font-semibold text-white transition hover:border-white/60 hover:bg-white/10">Check credit score basics</Link>
          </div>
          <p className="mt-8 inline-flex items-center gap-2 text-xs text-white/55"><ShieldCheck size={14} />Askus Fin is not a lender. Rates, terms and approvals are decided by the lender.</p>
        </div>
      </div>
    </Rise>
  </section>
)
