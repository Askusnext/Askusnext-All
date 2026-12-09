import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, BadgeCheck, Clock3, Layers } from 'lucide-react'
import { motion, useReducedMotion } from 'framer-motion'

const EASE = [0.22, 1, 0.36, 1] as const
const POINTS = [
  { Icon: Layers, title: 'Everything in one place', text: 'Loans, cards, credit score and bills' },
  { Icon: Clock3, title: 'Quick and simple', text: 'Plan in minutes, no clutter' },
  { Icon: BadgeCheck, title: 'Clear and careful', text: 'Lenders decide, we never lend' },
]

const LINES = ['Borrow smarter,', 'with a plan.']

/** Opening screen. The 3D coin behind it (CoinCanvas) sits to the right, marked by data-coin. */
export const HomeHero: React.FC = () => {
  const reduce = useReducedMotion()
  const rise = (d: number) => (reduce ? {} : { initial: { opacity: 0, y: 22 }, animate: { opacity: 1, y: 0 }, transition: { delay: d, duration: 1, ease: EASE } })
  return (
    <section data-coin="1.75,0.05,1.3,0" className="relative flex min-h-[calc(100svh-64px)] items-center font-[Poppins,sans-serif]">
      <div className="mx-auto w-full max-w-7xl px-4 pb-24 pt-16 sm:px-6 lg:pt-10">
        <div className="max-w-[640px] max-md:pt-[36vh]">
          <motion.span {...rise(0.2)} className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[.22em] text-[#e8c46a]">
            <span aria-hidden className="h-px w-8 bg-[#e8c46a]" />Plan before you apply
          </motion.span>
          <h1 className="mt-6 text-[46px] font-semibold leading-[1.02] tracking-[-0.035em] sm:text-[84px]">
            {LINES.map((l, i) => (
              <span key={l} className="block overflow-hidden pb-[0.06em]">
                <motion.span className={`block ${i === 1 ? 'bg-gradient-to-r from-[#f6dc9a] via-[#e8b84a] to-[#b8862b] bg-clip-text font-[Roboto_Serif,serif] italic text-transparent' : ''}`}
                  {...(reduce ? {} : { initial: { y: '105%' }, animate: { y: '0%' }, transition: { delay: 0.35 + i * 0.15, duration: 1.1, ease: EASE } })}>{l}</motion.span>
              </span>
            ))}
          </h1>
          <motion.p {...rise(0.75)} className="mt-7 max-w-md text-[15px] leading-relaxed text-white/65 sm:text-base">
            Compare options, check your readiness and get your documents in order. Loan terms, rates and approvals are always decided by the lender.
          </motion.p>
          <motion.div {...rise(0.9)} className="mt-9 flex flex-wrap items-center gap-3">
            <Link to="/loans/personal-loan" className="group inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#f6dc9a] to-[#e8b84a] px-7 py-4 text-sm font-semibold text-[#1d1300] shadow-[0_18px_40px_-14px_rgba(232,184,74,.8)] transition hover:-translate-y-0.5">
              Plan a personal loan <ArrowRight size={16} className="transition-transform group-hover:translate-x-0.5" />
            </Link>
            <Link to="/cibil-check" className="inline-flex items-center gap-2 rounded-full border border-white/20 px-7 py-4 text-sm font-semibold text-white/90 backdrop-blur transition hover:border-white/50">
              Know your credit score
            </Link>
          </motion.div>
          <motion.ul {...rise(1.05)} className="mt-14 grid max-w-xl gap-5 sm:grid-cols-3">
            {POINTS.map(({ Icon, title, text }) => (
              <li key={title} className="flex items-start gap-3">
                <Icon size={18} className="mt-0.5 shrink-0 text-[#e8c46a]" />
                <div><p className="text-sm font-semibold leading-snug">{title}</p><p className="mt-0.5 text-xs leading-snug text-white/50">{text}</p></div>
              </li>
            ))}
          </motion.ul>
        </div>
      </div>
      <motion.a href="#products" aria-label="Scroll down" {...(reduce ? {} : { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { delay: 1.6 } })}
        className="absolute bottom-8 left-1/2 hidden -translate-x-1/2 flex-col items-center gap-2 text-[10px] uppercase tracking-[.3em] text-white/40 md:flex">
        Scroll<span className="h-10 w-px overflow-hidden bg-white/15"><span className="block h-1/2 w-full animate-[finscroll_1.8s_ease-in-out_infinite] bg-[#e8c46a]" /></span>
      </motion.a>
    </section>
  )
}
