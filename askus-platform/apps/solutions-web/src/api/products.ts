import { STAFF_KEYS, authFetch } from './session';
import type { PaymentStart } from './quotationLink';

export interface Plan { id: string; product: string; plan: string; per: 'month' | 'year'; includes: string[]; base: number; gst: number; total: number }
export interface ProductOrder { id: string; txnId: string; planName: string; amount: number; name: string; mobile: string; email: string; status: 'Pending' | 'Paid' | 'Refunded'; createdAt: string; paidAt: string | null; refundNote?: string | null }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${process.env.NEXT_PUBLIC_API_BASE_URL ?? ''}/public/products${path}`, init);
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) {
    const m = body?.message;
    throw new Error(Array.isArray(m) ? m.join(' ') : typeof m === 'string' ? m : 'Something went wrong. Please try again.');
  }
  return body as T;
}

export const getPlans = () => call<{ online: boolean; gstPercent: number; plans: Plan[] }>('');
export const orderPlan = (buyer: { planId: string; name: string; mobile: string; email: string }) =>
  call<PaymentStart>('/order', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(buyer) });
export const orderStatus = (txnId: string) => call<{ paid: boolean; amount: number; plan: string }>(`/payment/${encodeURIComponent(txnId)}`);
export const markRefunded = (id: string, note: string) => authFetch<ProductOrder>(STAFF_KEYS, `/product-orders/${id}/refunded`, { method: 'POST', body: { note } });
export const listOrders = () => authFetch<ProductOrder[]>(STAFF_KEYS, '/product-orders');
