import { createHash, randomBytes, timingSafeEqual } from 'crypto';

/** PayU India hosted checkout: the hashes and the "what really happened" lookup. */
export interface PayuConfig { key: string; salt: string; live: boolean }

export function payuConfig(env: { PAYU_MERCHANT_KEY?: string; PAYU_MERCHANT_SALT?: string; PAYU_ENV?: string }): PayuConfig | null {
  const key = env.PAYU_MERCHANT_KEY?.trim();
  const salt = env.PAYU_MERCHANT_SALT?.trim();
  return key && salt ? { key, salt, live: env.PAYU_ENV?.trim().toLowerCase() === 'production' } : null;
}

const sha512 = (s: string) => createHash('sha512').update(s).digest('hex');
/** "|" separates the fields of the hash, so no value may contain it. */
export const payuText = (s: string, max: number) => s.replace(/\|/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
export const newTxnId = () => `Q${Date.now().toString(36)}${randomBytes(6).toString('hex')}`.slice(0, 25);
export const isPayuTxn = (id: string) => /^Q[0-9a-z]{8}[0-9a-f]{8,}$/.test(id);

export const payuAction = (c: PayuConfig) => `${c.live ? 'https://secure.payu.in' : 'https://test.payu.in'}/_payment`;

export type PayuFields = Record<'key' | 'txnid' | 'amount' | 'productinfo' | 'firstname' | 'email' | 'udf1' | 'udf2' | 'udf3', string>;

/** key|txnid|amount|productinfo|firstname|email|udf1|udf2|udf3|udf4|udf5||||||salt */
export const requestHash = (f: PayuFields, salt: string) =>
  sha512([f.key, f.txnid, f.amount, f.productinfo, f.firstname, f.email, f.udf1, f.udf2, f.udf3, '', '', '', '', '', '', '', salt].join('|'));

/** PayU's answer is signed in reverse order: salt|status||||||udf5|...|udf1|email|firstname|productinfo|amount|txnid|key */
export function responseIsGenuine(body: Record<string, unknown>, c: PayuConfig): boolean {
  const v = (k: string) => (typeof body[k] === 'string' ? (body[k] as string) : '');
  const parts = [c.salt, v('status'), '', '', '', '', '', v('udf5'), v('udf4'), v('udf3'), v('udf2'), v('udf1'), v('email'), v('firstname'), v('productinfo'), v('amount'), v('txnid'), c.key];
  if (v('additionalCharges')) parts.unshift(v('additionalCharges'));
  const want = Buffer.from(sha512(parts.join('|')));
  const got = Buffer.from(v('hash'));
  return want.length === got.length && timingSafeEqual(want, got);
}

export interface PayuTransaction { status?: string; amt?: string; udf1?: string; udf2?: string; udf3?: string }

/** Asks PayU about one transaction; null when it cannot be told. */
export async function verifyPayment(c: PayuConfig, txnid: string): Promise<PayuTransaction | null> {
  const command = 'verify_payment';
  const res = await fetch(`${c.live ? 'https://info.payu.in' : 'https://test.payu.in'}/merchant/postservice.php?form=2`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ key: c.key, command, var1: txnid, hash: sha512(`${c.key}|${command}|${txnid}|${c.salt}`) }).toString(),
    signal: AbortSignal.timeout(15_000),
  }).catch(() => null);
  const data = res?.ok ? ((await res.json().catch(() => null)) as { transaction_details?: Record<string, PayuTransaction> } | null) : null;
  return data?.transaction_details?.[txnid] ?? null;
}
