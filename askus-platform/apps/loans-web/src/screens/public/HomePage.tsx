import React from 'react'
import { PageShell } from '../../components/layout/PageShell'
import { HomeHero } from '../../components/home/HomeHero'
import { ProductSections } from '../../components/home/ProductSections'
import { CtaBand, EmiPlanner, HowItWorks } from '../../components/home/HomeSections'

export const HomePage: React.FC = () => (
  <PageShell>
    <HomeHero />
    <ProductSections />
    <EmiPlanner />
    <HowItWorks />
    <CtaBand />
  </PageShell>
)
