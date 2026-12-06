import React from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { PromoCarousel } from './PromoCarousel'
import { assetUrl, finUrl } from '../../constants/navigation'

const POINTS = [
  { icon: 'onestop.svg', title: 'Everything in one place', text: 'Loans, cards, credit score and bills' },
  { icon: 'quick.svg', title: 'Quick and simple', text: 'Plan in minutes, no clutter' },
  { icon: 'trustworthy.svg', title: 'Clear and careful', text: 'Lenders decide, we never lend' },
]

/** Top of the home page. All artwork is original (see /public/assets/fin). */
export const HomeHero: React.FC = () => (
  <section className="relative overflow-hidden bg-gradient-to-b from-[#e8f1ff] via-[#f5f9ff] to-white font-[Poppins,sans-serif]">
    <div
      aria-hidden
      className="pointer-events-none absolute inset-x-0 top-0 h-[340px] sm:h-[430px] lg:inset-0 lg:h-auto"
      // never zoomed in: at least 1100px wide so coins and sparkles stay small on phones
      style={{ backgroundImage: `url(${finUrl('art/hero-backdrop.svg')})`, backgroundSize: 'max(100%, 1100px) auto', backgroundPosition: 'center top', backgroundRepeat: 'no-repeat' }}
    />
    <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 pb-10 pt-10 sm:px-6 lg:grid-cols-[1.05fr_1fr] lg:pb-14 lg:pt-16">
      <div className="min-w-0">
        <span className="inline-flex items-center gap-2 rounded-full bg-white/85 px-3 py-1 text-xs font-semibold text-[#1f6bff] ring-1 ring-[#cfe0ff] backdrop-blur">
          <span aria-hidden className="h-2 w-2 rounded-full bg-[#12b5a6]" />
          Plan before you apply
        </span>
        <h1 className="mt-4 bg-gradient-to-r from-[#1f6bff] via-[#2b8cf0] to-[#12b5a6] bg-clip-text font-[Roboto_Serif,serif] text-4xl font-extrabold leading-tight text-transparent sm:text-6xl">
          Borrow smarter,
          <br />
          with a plan
        </h1>
        <p className="mt-4 font-[Roboto_Serif,serif] text-xl font-semibold italic text-[#0b2a6b] sm:text-2xl">Every goal, one clear step at a time</p>
        <p className="mt-3 max-w-md text-sm leading-relaxed text-slate-600">
          Compare options, check your readiness and get your documents in order. Loan terms, rates and approvals are always decided by the lender.
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <Link
            to="/loans/personal-loan"
            className="inline-flex items-center gap-2 rounded-full bg-[#1f6bff] px-6 py-3 text-sm font-semibold text-white shadow-[0_10px_22px_rgba(31,107,255,0.35)] transition hover:bg-[#1857d6] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1f6bff]/30"
          >
            Plan a personal loan <ArrowRight size={16} />
          </Link>
          <Link
            to="/cibil-check"
            className="inline-flex items-center gap-2 rounded-full border border-[#bcd2fb] bg-white px-6 py-3 text-sm font-semibold text-[#0b2a6b] transition hover:border-[#1f6bff] hover:text-[#1f6bff] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1f6bff]/20"
          >
            Know your credit score
          </Link>
        </div>

        <ul className="mt-8 grid max-w-xl gap-4 sm:grid-cols-3">
          {POINTS.map((p) => (
            <li key={p.icon} className="flex items-start gap-3">
              <img src={assetUrl(p.icon)} alt="" width={36} height={36} className="mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-semibold leading-snug text-[#14233f]">{p.title}</p>
                <p className="mt-0.5 text-xs leading-snug text-slate-500">{p.text}</p>
              </div>
            </li>
          ))}
        </ul>
      </div>
      <PromoCarousel />
    </div>
  </section>
)
