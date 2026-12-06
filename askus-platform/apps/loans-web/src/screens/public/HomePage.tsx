import React from 'react'
import { PageShell } from '../../components/layout/PageShell'
import { HomeHero } from '../../components/home/HomeHero'
import { ProductSections } from '../../components/home/ProductSections'
import { finUrl } from '../../constants/navigation'

export const HomePage: React.FC = () => (
  <PageShell>
    <HomeHero />
    <ProductSections />
    {/* our own skyline illustration, tiled sideways */}
    <div className="bg-[#f7f9fd]">
      <div
        aria-hidden
        className="h-20 w-full bg-repeat-x bg-bottom sm:h-24"
        style={{ backgroundImage: `url(${finUrl('art/skyline.svg')})`, backgroundSize: 'auto 100%' }}
      />
    </div>
  </PageShell>
)
