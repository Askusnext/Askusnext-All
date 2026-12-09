import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, BadgeCheck, Clock3, Layers } from 'lucide-react'
import { motion, useReducedMotion } from 'framer-motion'
import { PromoCarousel } from './PromoCarousel'
import LazyVideo from './LazyVideo'

const EASE = [0.22, 1, 0.36, 1] as const
const POINTS = [
  { Icon: Layers, title: 'Everything in one place', text: 'Loans, cards, credit score and bills' },
  { Icon: Clock3, title: 'Quick and simple', text: 'Plan in minutes, no clutter' },
  { Icon: BadgeCheck, title: 'Clear and careful', text: 'Lenders decide, we never lend' },
]

/**
 * Top of the home page: a slow, shallow-focus film of new house keys behind the headline
 * (stock footage from Pexels, free for commercial use). The poster shows until the film is ready,
 * phones get a lighter encode, and reduced-motion / data-saver keep the poster only.
 */
export const HomeHero: React.FC = () => {
  const reduce = useReducedMotion()
  const rise = (d: number) => (reduce ? {} : { initial: { opacity: 0, y: 18 }, animate: { opacity: 1, y: 0 }, transition: { delay: d, duration: 0.9, ease: EASE } })
  return (
    <section className="relative isolate overflow-hidden bg-[#06142f] font-[Poppins,sans-serif] text-white">
      <div aria-hidden className="absolute inset-0 -z-20">
        <LazyVideo eager src="/videos/hero.mp4" poster="/videos/hero-poster.webp" className="h-full w-full object-cover" />
      </div>
      {/* grade: darkest behind the words, the keys stay visible on the right */}
      <div aria-hidden className="absolute inset-0 -z-10 bg-[linear-gradient(90deg,rgba(4,14,36,.92)_0%,rgba(4,14,36,.72)_42%,rgba(4,14,36,.25)_75%,rgba(4,14,36,.45)_100%),linear-gradient(180deg,rgba(4,14,36,.35),transparent_35%,rgba(4,14,36,.75))]" />

      {/* phones: the words sit over the whole film, so darken it evenly */}
      <div aria-hidden className="absolute inset-0 -z-10 bg-[#040e24]/60 lg:hidden" />

      <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 pb-14 pt-14 sm:px-6 lg:min-h-[640px] lg:grid-cols-[1.05fr_1fr] lg:pb-20 lg:pt-20">
        <div className="min-w-0">
          <motion.span {...rise(0.1)} className="inline-flex items-center gap-2 rounded-full bg-white/10 px-3.5 py-1.5 text-xs font-semibold text-white/90 ring-1 ring-white/20 backdrop-blur">
            <span aria-hidden className="h-2 w-2 rounded-full bg-[#12b5a6]" />
            Plan before you apply
          </motion.span>
          <motion.h1 {...rise(0.25)} className="mt-5 text-[42px] font-semibold leading-[1.05] tracking-[-0.02em] sm:text-[64px]">
            Borrow smarter,
            <br />
            <span className="bg-gradient-to-r from-[#ffd36b] via-[#ffc24a] to-[#ffe9a8] bg-clip-text font-[Roboto_Serif,serif] font-bold italic text-transparent">with a plan.</span>
          </motion.h1>
          <motion.p {...rise(0.45)} className="mt-5 max-w-md text-[15px] leading-relaxed text-white/75 sm:text-base">
            Compare options, check your readiness and get your documents in order. Loan terms, rates and approvals are always decided by the lender.
          </motion.p>

          <motion.div {...rise(0.6)} className="mt-8 flex flex-wrap items-center gap-3">
            <Link
              to="/loans/personal-loan"
              className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-[#ffd36b] to-[#ffb020] px-7 py-3.5 text-sm font-semibold text-[#2a1b00] shadow-[0_14px_30px_-10px_rgba(255,176,32,.7)] transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-amber-300/40"
            >
              Plan a personal loan <ArrowRight size={16} />
            </Link>
            <Link
              to="/cibil-check"
              className="inline-flex items-center gap-2 rounded-full border border-white/30 bg-white/5 px-7 py-3.5 text-sm font-semibold text-white backdrop-blur transition hover:border-white/60 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/20"
            >
              Know your credit score
            </Link>
          </motion.div>

          <motion.ul {...rise(0.8)} className="mt-10 grid max-w-xl gap-5 border-t border-white/15 pt-6 sm:grid-cols-3">
            {POINTS.map(({ Icon, title, text }) => (
              <li key={title} className="flex items-start gap-3">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-white/10 text-[#ffd36b] ring-1 ring-white/15"><Icon size={17} /></span>
                <div>
                  <p className="text-sm font-semibold leading-snug">{title}</p>
                  <p className="mt-0.5 text-xs leading-snug text-white/60">{text}</p>
                </div>
              </li>
            ))}
          </motion.ul>
        </div>
        <motion.div {...(reduce ? {} : { initial: { opacity: 0, y: 30, scale: 0.97 }, animate: { opacity: 1, y: 0, scale: 1 }, transition: { delay: 0.5, duration: 1.1, ease: EASE } })}>
          <PromoCarousel />
        </motion.div>
      </div>
    </section>
  )
}
