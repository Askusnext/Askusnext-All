export interface PromoSlide {
  title: string
  highlight?: string
  bullets: string[]
  cta: string
  to: string
  /** Illustration under /assets/fin, for example art/slide-emi.svg */
  art: string
  gradient: string
}

export const PROMO_SLIDES: PromoSlide[] = [
  {
    title: 'Plan your personal loan',
    highlight: 'Check EMI in seconds',
    bullets: ['Pick amount and tenure', 'Readiness check, nothing submitted'],
    cta: 'Plan Now',
    to: '/loans/personal-loan',
    art: 'art/slide-emi.svg',
    gradient: 'from-[#3b0764] via-[#581c87] to-[#7e22ce]'
  },
  {
    title: 'Know before you apply',
    highlight: 'Credit score basics',
    bullets: ['What affects your score', 'How to read a bureau report'],
    cta: 'Read Guide',
    to: '/cibil-check',
    art: 'art/slide-score.svg',
    gradient: 'from-[#052f5f] via-[#0a3d78] to-[#0052cc]'
  },
  {
    title: 'Get your documents ready',
    highlight: 'Company-wise checklist',
    bullets: ['Bank salary vs cash salary', 'Lender-specific guidance'],
    cta: 'View Guide',
    to: '/document-guide',
    art: 'art/slide-docs.svg',
    gradient: 'from-[#064e3b] via-[#065f46] to-[#047857]'
  }
]

