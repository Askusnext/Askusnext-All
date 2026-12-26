import { createHash } from 'crypto';
import { priceOf, PRODUCT_PLANS } from '../src/solutions/product-plans';
import { ProductOrdersService } from '../src/solutions/product-orders.service';

const sha = (s: string) => createHash('sha512').update(s).digest('hex');
const realFetch = global.fetch;
afterAll(() => { global.fetch = realFetch; });

function setup() {
  const rows: any[] = [];
  const repo: any = {
    create: (x: any) => ({ ...x, id: `0000000${rows.length + 1}-0000-0000-0000-000000000000` }),
    save: async (x: any) => { if (!rows.includes(x)) rows.push(x); return x; },
    findOne: async ({ where }: any) => rows.find((r) => r.txnId === where.txnId) ?? null,
  };
  const known: Record<string, any> = {};
  global.fetch = jest.fn(async (_u: string, init: any) => {
    const id = new URLSearchParams(init.body).get('var1')!;
    return new Response(JSON.stringify({ transaction_details: { [id]: known[id] ?? { status: 'Not Found' } } }));
  }) as never;
  const env: Record<string, string> = { PAYU_MERCHANT_KEY: 'k', PAYU_MERCHANT_SALT: 's' };
  return { service: new ProductOrdersService(repo, { get: (k: string) => env[k] } as never), rows, known, env };
}

const buyer = { planId: 'ai-agent-monthly', name: 'Asha', mobile: '9876543210', email: 'A@B.co' };

describe('selling Askus products', () => {
  it('prices every plan with 18% GST', () => {
    expect(PRODUCT_PLANS.map((p) => priceOf(p).total)).toEqual([1416, 14160, 1060.82, 2714]);
  });

  it('charges the server price with a valid hash and marks the order paid only for the full amount', async () => {
    const { service, rows, known } = setup();
    const { form } = await service.start({ ...buyer, amount: 1 } as never, 'https://api.example/api');
    const f = form.fields;
    expect(f.amount).toBe('1060.82');
    expect(f.hash).toBe(sha(`k|${f.txnid}|1060.82|AskUs AI Agent - Monthly|Asha|a@b.co|${rows[0].id}|ai-agent-monthly|||||||||s`));
    expect(await service.status(f.txnid)).toMatchObject({ paid: false });
    known[f.txnid] = { status: 'success', amt: '899.00', udf1: rows[0].id };
    expect(await service.status(f.txnid)).toMatchObject({ paid: false });
    known[f.txnid] = { status: 'success', amt: '1060.82', udf1: rows[0].id };
    expect(await service.status(f.txnid)).toEqual({ paid: true, amount: 1060.82, plan: 'AskUs AI Agent - Monthly' });
    expect(rows[0].status).toBe('Paid');
  });

  it('records a refund only on a paid order, and it never turns Paid again', async () => {
    const { service, rows, known } = setup();
    const { form } = await service.start(buyer, 'https://a');
    const txn = form.fields.txnid;
    (service as any).orders.findOne = async ({ where }: any) => rows.find((r) => (where.id ? r.id === where.id : r.txnId === where.txnId)) ?? null;
    await expect(service.markRefunded(rows[0].id, 'PayU ref 1', { id: 'a1', name: 'Admin', roles: [] })).rejects.toThrow(/Only a paid order/);
    known[txn] = { status: 'success', amt: '1060.82', udf1: rows[0].id };
    await service.status(txn);
    await service.markRefunded(rows[0].id, 'PayU ref 1', { id: 'a1', name: 'Admin', roles: [] });
    expect(rows[0]).toMatchObject({ status: 'Refunded', refundNote: 'PayU ref 1 (by Admin)' });
    expect(await service.status(txn)).toMatchObject({ paid: false });
    expect(rows[0].status).toBe('Refunded');
  });

  it('refuses an unknown plan, and offers no payment without PayU keys', async () => {
    const { service, env } = setup();
    await expect(service.start({ ...buyer, planId: 'free' }, 'https://a')).rejects.toThrow(/Choose a plan/);
    delete env.PAYU_MERCHANT_KEY;
    expect(service.plans().online).toBe(false);
    await expect(service.start(buyer, 'https://a')).rejects.toThrow(/not set up/);
  });
});
