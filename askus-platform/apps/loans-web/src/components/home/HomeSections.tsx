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
  <span className={`text-[11px] font-semibold uppercase tracking-[.22em] ${light ? 'text-[#e8c46a]' : 'text-[#e8c46a]'}`}>{children}</span>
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
    <section data-coin="-2.15,0.75,0.95,2" className="py-20 font-[Poppins,sans-serif] sm:py-28" aria-labelledby="emi-title">
      <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-[1fr_1fr] lg:gap-16">
        <Rise className="lg:col-start-2 lg:row-start-1">
          <Eyebrow>Plan first</Eyebrow>
          <h2 id="emi-title" className="mt-3 text-[36px] font-semibold leading-[1.05] tracking-[-0.03em] text-white sm:text-[60px]">
            Know your EMI <span className="font-[Roboto_Serif,serif] italic text-[#e8c46a]">before</span> you apply
          </h2>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-white/60">
            Move the sliders to see a monthly instalment that fits your budget. It is an estimate: the lender sets the actual rate after checking your profile.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link to="/loans/personal-loan" className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#f6dc9a] to-[#e8b84a] px-6 py-3.5 text-sm font-semibold text-[#1d1300] transition hover:-translate-y-0.5">Plan this loan <ArrowRight size={16} /></Link>
            <Link to="/calculator" className="inline-flex items-center gap-2 rounded-full border border-white/20 px-6 py-3.5 text-sm font-semibold text-white transition hover:border-white/50"><Calculator size={16} />Full calculator</Link>
          </div>
        </Rise>

        <Rise delay={0.1} className="lg:col-start-1 lg:row-start-1 lg:mt-[38vh]">
          <div className="relative overflow-hidden rounded-[32px] bg-[#0b0f1a]/75 p-6 text-white ring-1 ring-white/10 backdrop-blur-xl shadow-[0_40px_80px_-36px_rgba(0,0,0,.9)] sm:p-9">
            <div aria-hidden className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[#e8b84a]/15 blur-3xl" />
            <div aria-hidden className="pointer-events-none absolute -bottom-28 -left-16 h-64 w-64 rounded-full bg-[#ffb020]/15 blur-3xl" />
            <div className="relative grid gap-8 sm:grid-cols-[1fr_auto] sm:items-end">
              <div>
                <p className="text-sm text-white/60">Your estimated EMI</p>
                <p className="mt-1 text-[44px] font-semibold leading-none tracking-tight tabular-nums text-[#f6dc9a] sm:text-[56px]">{inr(emi)}<span className="ml-1 text-lg font-medium text-white/50">/month</span></p>
              </div>
              <dl className="grid grid-cols-2 gap-6 text-sm sm:text-right">
                <div><dt className="text-white/55">Interest</dt><dd className="mt-0.5 font-semibold tabular-nums">{inr(interest)}</dd></div>
                <div><dt className="text-white/55">Total payable</dt><dd className="mt-0.5 font-semibold tabular-nums">{inr(total)}</dd></div>
              </dl>
            </div>
            <div className="relative mt-6 flex h-2.5 overflow-hidden rounded-full bg-white/10" aria-hidden>
              <span className="h-full bg-gradient-to-r from-[#7a8cb8] to-[#b9c6e4] transition-[width] duration-500" style={{ width: `${principalShare}%` }} />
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
  <section data-coin="2.8,1.25,0.7,3" className="py-20 font-[Poppins,sans-serif] sm:py-28" aria-labelledby="how-title">
    <div className="mx-auto max-w-7xl px-4 sm:px-6">
      <Rise className="max-w-2xl">
        <Eyebrow>How it works</Eyebrow>
        <h2 id="how-title" className="mt-3 text-[36px] font-semibold leading-[1.05] tracking-[-0.03em] text-white sm:text-[60px]">From first question to <span className="font-[Roboto_Serif,serif] italic text-[#e8c46a]">final answer</span></h2>
      </Rise>
      <div className="relative mt-12">
      <span aria-hidden className="absolute left-0 right-0 top-7 hidden h-px bg-gradient-to-r from-transparent via-white/20 to-transparent lg:block" />
      <ol className="relative grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
        {STEPS.map(({ Icon, title, text }, i) => (
            <motion.li key={title} className="relative list-none" initial={reduce ? false : { opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: '0px 0px -12% 0px' }} transition={{ duration: 0.8, delay: i * 0.08, ease: EASE }}>
              <span className="relative grid h-14 w-14 place-items-center rounded-2xl bg-white/[.06] text-[#e8c46a] ring-1 ring-white/15 backdrop-blur">
                <Icon size={22} />
                <span className="absolute -right-2 -top-2 grid h-6 w-6 place-items-center rounded-full bg-[#e8c46a] text-[11px] font-bold text-[#1d1300] ring-4 ring-[#05070d]">{i + 1}</span>
              </span>
              <h3 className="mt-5 text-lg font-semibold text-white">{title}</h3>
              <p className="mt-1.5 max-w-[16rem] text-sm leading-relaxed text-white/55">{text}</p>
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
  <section data-coin="0,0.95,1.0,4" className="px-4 pb-24 pt-[34vh] font-[Poppins,sans-serif] sm:px-6 sm:pb-32">
    <Rise className="mx-auto max-w-7xl">
      <div className="relative overflow-hidden px-2 py-6 text-center text-white sm:py-10">
        
        <div className="relative">
          <Eyebrow light>Ready when you are</Eyebrow>
          <h2 className="mx-auto mt-4 max-w-2xl text-[38px] font-semibold leading-[1.04] tracking-[-0.035em] sm:text-[72px]">
            Your next big step, <span className="font-[Roboto_Serif,serif] italic text-[#e8c46a]">planned properly.</span>
          </h2>
          <div className="mt-9 flex flex-wrap justify-center gap-3">
            <Link to="/loans/personal-loan" className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#f6dc9a] to-[#e8b84a] px-7 py-4 text-sm font-semibold text-[#1d1300] shadow-[0_18px_40px_-14px_rgba(232,184,74,.8)] transition hover:-translate-y-0.5">Start planning <ArrowRight size={16} /></Link>
            <Link to="/cibil-check" className="inline-flex items-center gap-2 rounded-full border border-white/30 px-7 py-3.5 text-sm font-semibold text-white transition hover:border-white/60 hover:bg-white/10">Check credit score basics</Link>
          </div>
          <p className="mt-8 inline-flex items-center gap-2 text-xs text-white/45"><ShieldCheck size={14} />Askus Fin is not a lender. Rates, terms and approvals are decided by the lender.</p>
        </div>
      </div>
    </Rise>
  </section>
)
