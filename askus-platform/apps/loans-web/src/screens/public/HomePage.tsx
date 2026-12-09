import React from 'react'
import { PageShell } from '../../components/layout/PageShell'
import { HomeHero } from '../../components/home/HomeHero'
import { ProductSections } from '../../components/home/ProductSections'
import { CtaBand, EmiPlanner, HowItWorks } from '../../components/home/HomeSections'
import { CoinCanvas } from '../../components/home/CoinCanvas'

const TICKER = ['Personal loans', 'Home loans', 'Business loans', 'Loan against property', 'Credit score', 'Credit cards', 'Fixed deposits', 'Mutual funds']

/** Home: a dark, scroll-driven 3D page. The coin (CoinCanvas) moves to each section's data-coin mark. */
export const HomePage: React.FC = () => (
  <PageShell>
    <div className="relative isolate bg-[#05070d] text-white">
      <CoinCanvas />
      <div className="relative z-10">
        <HomeHero />
        <div aria-hidden className="overflow-hidden border-y border-white/10 bg-black/30 py-5 backdrop-blur">
          <div className="flex w-max animate-[finticker_38s_linear_infinite] gap-12 whitespace-nowrap font-[Poppins,sans-serif] text-sm uppercase tracking-[.25em] text-white/45">
            {[...TICKER, ...TICKER].map((t, i) => <span key={i} className="flex items-center gap-12">{t}<span className="text-[#e8c46a]">✦</span></span>)}
          </div>
        </div>
        <ProductSections />
        <EmiPlanner />
        <HowItWorks />
        <CtaBand />
      </div>
    </div>
  </PageShell>
)
