/** What Askus sells online. Prices are before GST and live only here: a browser never names an amount. */
export const PRODUCT_GST_PERCENT = 18;

export interface ProductPlan { id: string; product: string; plan: string; base: number; per: 'month' | 'year'; includes: string[] }

export const PRODUCT_PLANS: ProductPlan[] = [
  { id: 'software-monthly', product: 'Askus Software (CRM)', plan: 'Monthly', base: 1000, per: 'month', includes: ['Askus CRM software for one month'] },
  { id: 'software-yearly', product: 'Askus Software (CRM)', plan: 'Yearly', base: 12000, per: 'year', includes: ['Askus CRM software for one year'] },
  { id: 'ai-agent-monthly', product: 'AskUs AI Agent', plan: 'Monthly', base: 899, per: 'month', includes: ['AskUs AI Agent for one month'] },
  { id: 'car-care-monthly', product: 'Askus Car Care', plan: 'Monthly', base: 2300, per: 'month', includes: ['Car wash: 2 times a month', 'Car polish: 1 time a month', 'Car service: 1 time a month'] },
];

/** The plan's price with GST, in rupees and paise. */
export function priceOf(p: ProductPlan) {
  const gst = Math.round(p.base * PRODUCT_GST_PERCENT) / 100;
  return { base: p.base, gst, total: Math.round((p.base + gst) * 100) / 100 };
}

export const findPlan = (id: string) => PRODUCT_PLANS.find((p) => p.id === id);
