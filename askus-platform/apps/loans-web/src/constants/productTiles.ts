// Home page product tiles. The artwork is our own: one icon per tile in /public/assets/fin/tiles
// (small animated SVGs that respect reduced motion).
// Tiles marked `soon` have no live product/flow yet and say so.

export interface ProductTile {
  label: string
  to: string
  /** File under /assets/fin, for example tiles/home-loan.svg */
  icon: string
  badge?: string
  soon?: boolean
}

export interface ProductSection {
  title: string
  tiles: ProductTile[]
}

export const PRODUCT_SECTIONS: ProductSection[] = [
  {
    title: 'Loans and Cards',
    tiles: [
      { label: 'Personal Loan', to: '/loans/quotes?type=personal-loan', icon: 'tiles/personal-loan.svg', badge: 'Popular' },
      { label: 'Credit Cards', to: '/explore/credit-card', icon: 'tiles/credit-cards.svg', badge: 'Guide' },
      { label: 'Business Loan', to: '/loans/quotes?type=business-loan', icon: 'tiles/business-loan.svg' },
      { label: 'Home Loan', to: '/loans/quotes?type=home-loan', icon: 'tiles/home-loan.svg' },
      { label: 'Loan Against\nProperty', to: '/loans/quotes?type=loan-against-property', icon: 'tiles/loan-against-property.svg' },
      { label: 'FD\nCredit Cards', to: '/explore/fd-credit-cards', icon: 'tiles/fd-credit-cards.svg' },
      { label: 'Instant\nPersonal Loan', to: '/loans/quotes?type=instant-personal-loan', icon: 'tiles/instant-personal-loan.svg' },
      { label: 'Consumer\nDurable Loan', to: '/loans/quotes?type=consumer-durable-loan', icon: 'tiles/consumer-durable-loan.svg' },
    ],
  },
  {
    title: 'Credit Score & Bill Payments',
    tiles: [
      { label: 'CIBIL Score\nCheck', to: '/cibil-check', icon: 'tiles/cibil-score.svg', badge: 'Info' },
      { label: 'Credit Health\nPro', to: '/explore/credit-health-pro', icon: 'tiles/credit-health-pro.svg' },
      { label: 'Video\nCredit Report', to: '/explore/video-credit-report', icon: 'tiles/video-credit-report.svg' },
      { label: 'Credit\nCard Bill', to: '/services/credit-card-bill', icon: 'tiles/credit-card-bill.svg', soon: true },
      { label: 'FASTag\nRecharge', to: '/explore/fastag-recharge', icon: 'tiles/fastag-recharge.svg', soon: true },
      { label: 'Mobile\nRecharge', to: '/explore/mobile-recharge', icon: 'tiles/mobile-recharge.svg', soon: true },
      { label: 'Brand\nVouchers', to: '/explore/brand-vouchers', icon: 'tiles/brand-vouchers.svg', soon: true },
      { label: 'Explore More', to: '/calculators', icon: 'tiles/explore-more.svg' },
    ],
  },
  {
    title: 'Investment & Insurance Products',
    tiles: [
      { label: 'Bonds', to: '/explore/bonds', icon: 'tiles/bonds.svg' },
      { label: 'Mutual Funds', to: '/explore/invest-in-mutual-funds', icon: 'tiles/mutual-funds.svg' },
      { label: 'Daily SIP', to: '/explore/daily-sip', icon: 'tiles/daily-sip.svg' },
      { label: 'Fixed Deposits', to: '/explore/fixed-deposit', icon: 'tiles/fixed-deposits.svg' },
      { label: 'Health Insurance', to: '/explore/health-insurance', icon: 'tiles/health-insurance.svg' },
      { label: 'Term Life\nInsurance', to: '/explore/term-life-insurance', icon: 'tiles/term-life-insurance.svg' },
      { label: 'National\nPension Scheme', to: '/explore/nps-national-pension-scheme', icon: 'tiles/nps-national-pension.svg' },
      { label: 'All Insurance\nProducts', to: '/explore/all-insurance-products', icon: 'tiles/all-insurance.svg' },
    ],
  },
]
