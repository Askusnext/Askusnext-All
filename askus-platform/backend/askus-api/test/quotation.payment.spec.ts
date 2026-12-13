import { QuotationPaymentService, ticketOfLink } from '../src/solutions/quotation-payment.service';
import { makeQuoteToken } from '../src/solutions/quotation-link';

const ID = '19d737a2-c4f2-464b-ac49-836d0c781b97';
const token = () => makeQuoteToken('secret', ID, Date.now() + 60_000);

/** A work item with two quotes, and a Cashfree that remembers the links made on it. */
function setup() {
  const ticket: any = {
    id: ID, ticketNumber: 'TKT-1', customerName: 'C', customerMobile: '+91 98765 43210', payment: { amount: 0, paymentStatus: 'Pending' }, activityLog: [],
    quotationComparison: { rows: [{ insurer: 'national', payable: 9108 }, { insurer: 'new india', policyAmount: 12803 }] },
  };
  const repo: any = { findOne: async ({ where }: any) => (where.id === ID ? ticket : null), save: async (t: any) => t };
  repo.manager = { transaction: async (fn: any) => fn({ getRepository: () => repo }) };
  const links = new Map<string, any>();
  const made: any[] = [];
  global.fetch = jest.fn(async (url: string, init: any) => {
    expect(url.startsWith('https://sandbox.cashfree.com/pg/links')).toBe(true);
    if (init.method === 'POST') {
      const body = JSON.parse(init.body);
      made.push(body);
      links.set(body.link_id, { ...body, link_status: 'ACTIVE', link_url: `https://pay.example/${body.link_id}` });
      return new Response(JSON.stringify(links.get(body.link_id)), { status: 200 });
    }
    const link = links.get(url.split('/links/')[1]);
    return new Response(JSON.stringify(link ?? { message: 'not found' }), { status: link ? 200 : 404 });
  }) as never;
  const env: Record<string, string> = { CASHFREE_APP_ID: 'a', CASHFREE_SECRET_KEY: 's', JWT_SECRET: 'secret' };
  const service = new QuotationPaymentService(repo, { get: (k: string) => env[k], getOrThrow: (k: string) => env[k] } as never);
  return { service, ticket, links, made, env };
}

const realFetch = global.fetch;
afterAll(() => { global.fetch = realFetch; });

describe('paying a quotation through Cashfree', () => {
  const start = (s: QuotationPaymentService, row = 0) => s.start(token(), row, 'https://askus.example', 'https://api.example/api');

  it('makes a link for the saved amount of that insurer, and reuses it on a second tap', async () => {
    const { service, made } = setup();
    const first = await start(service);
    expect(await start(service)).toEqual(first);
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ link_amount: 9108, link_notes: { insurer: 'national' }, customer_details: { customer_phone: '9876543210' } });
    expect(made[0].link_meta.notify_url).toBe('https://api.example/api/public/payments/cashfree');
    expect(made[0].link_id.length).toBeLessThanOrEqual(50);
    expect(ticketOfLink(made[0].link_id)).toBe(ID);
  });

  it('marks the work item paid only when Cashfree says so, and only once', async () => {
    const { service, ticket, links, made } = setup();
    await start(service, 1);
    const id = made[0].link_id;
    expect(await service.confirm(id)).toEqual({ paid: false });
    expect(ticket.payment.paymentStatus).toBe('Pending');
    Object.assign(links.get(id), { link_status: 'PAID', link_amount_paid: 12803 });
    expect(await service.status(token(), id)).toMatchObject({ paid: true, amount: 12803, insurer: 'new india' });
    await service.confirm(id);
    expect(ticket.payment).toMatchObject({ paymentStatus: 'Paid', amount: 12803, paymentMode: 'Cashfree', transactionId: id });
    expect(ticket.activityLog).toHaveLength(1);
    await expect(start(service, 0)).rejects.toThrow(/already been paid/);
  });

  it('refuses a bad token, a missing company, another item\'s link and a server without keys', async () => {
    const { service, env } = setup();
    await expect(service.start('x.y.z', 0, 'https://a', 'https://b')).rejects.toThrow(/expired or is not valid/);
    await expect(start(service, 7)).rejects.toThrow(/no amount/);
    await expect(service.status(token(), `q-${'0'.repeat(32)}-0-abcdef`)).rejects.toThrow(/not found/);
    expect(await service.confirm('TKT-1_123')).toEqual({ paid: false });
    delete env.CASHFREE_APP_ID;
    await expect(start(service)).rejects.toThrow(/not set up/);
  });
});
