import { createHmac, timingSafeEqual } from 'crypto';
import type { QuotationComparisonData, QuotationContext } from './quotation-comparison';
import { cashfreeSettings } from './cashfree-config';

/** The web page a customer opens without signing in. The link names one work item, expires and cannot be altered. */
const sign = (secret: string, data: string) => createHmac('sha256', secret).update(`quote-link|${data}`).digest('base64url');

export function makeQuoteToken(secret: string, ticketId: string, expiresAt: number) {
  const data = `${ticketId}.${Math.floor(expiresAt / 1000)}`;
  return `${data}.${sign(secret, data)}`;
}

/** The website's own address, for links written into documents. Null when none is configured. */
export function webOrigin(env: { PUBLIC_WEB_URL?: string; CORS_ORIGINS?: string }) {
  const listed = (env.CORS_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const url = env.PUBLIC_WEB_URL?.trim() || listed.find((s) => s.startsWith('https://')) || listed[0];
  return url ? url.replace(/\/+$/, '') : null;
}

/** Askus's UPI address, shown to customers so they can pay. Null until UPI_PAYEE_ID is set (or if it is not one). */
export function upiPayee(env: { UPI_PAYEE_ID?: string; UPI_PAYEE_NAME?: string }) {
  const id = env.UPI_PAYEE_ID?.trim();
  if (!id || !/^[\w.-]+@[\w.-]+$/.test(id)) return null;
  return { id, name: env.UPI_PAYEE_NAME?.trim() || 'Askus Next Global Solutions' };
}

/** Whether a payment gateway's keys are set (PayU or Cashfree), so customers can be offered online payment. */
export const gatewayConfigured = (env: Record<string, string | undefined>) =>
  !!(env.PAYU_MERCHANT_KEY && env.PAYU_MERCHANT_SALT) || !!cashfreeSettings(env);

/** The work item a token is for; null when it is forged or out of date. */
export function readQuoteToken(secret: string, token: string, now = Date.now()): string | null {
  const [id, exp, sig] = token.split('.');
  if (!id || !exp || !sig || !(Number(exp) * 1000 > now)) return null;
  const want = Buffer.from(sign(secret, `${id}.${exp}`));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got) ? id : null;
}

/**
 * What the customer may see. Fields are picked one by one, never spread: commission, our margin, booked-via, grid
 * points and OD discount must not leave the company.
 */
export function customerQuotation(ctx: QuotationContext & { fuelType?: string | null; goodsCarriage?: boolean }, data: QuotationComparisonData) {
  return {
    customerName: ctx.customerName,
    vehicleRegNo: ctx.vehicleRegNo,
    makeModel: ctx.makeModel,
    fuelType: ctx.fuelType ?? null,
    expiryDate: ctx.expiryDate ?? null,
    registrationDate: ctx.registrationDate ?? null,
    quoteDate: data.quoteDate ?? null,
    ccGvw: data.ccGvw ?? null,
    /** A Goods Carrying commercial vehicle's TP premium is taxed at the lower GST rate (see quotePremium). */
    goodsCarriage: !!ctx.goodsCarriage,
    rows: data.rows.map((r) => ({
      insurer: r.insurer, policyType: r.policyType, idv: r.idv, odPremium: r.odPremium, tpPremium: r.tpPremium,
      addons: (r.addons ?? []).map((a) => ({ label: a.label, amount: a.amount, side: a.side })),
      policyAmount: r.policyAmount, offer: r.offer, payable: r.payable, paymentLink: r.paymentLink,
    })),
  };
}
