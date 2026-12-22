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
    expect(ticket.payment).toMatchObject({ paymentStatus: 'Paid', amount: 12803, paymentMode: 'Cashfree', transactionId: id, collectedAmount: 12803 });
    expect(ticket.activityLog).toHaveLength(1);
    await expect(start(service, 0)).rejects.toThrow(/already been paid/);
  });

  it('adds an online payment to what was already collected by hand', async () => {
    const { service, ticket, links, made } = setup();
    ticket.payment.collectedAmount = 3000;
    await start(service);
    Object.assign(links.get(made[0].link_id), { link_status: 'PAID', link_amount_paid: 6108 });
    await service.confirm(made[0].link_id);
    await service.confirm(made[0].link_id);
    expect(ticket.payment.collectedAmount).toBe(9108);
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

describe('paying a quotation through PayU', () => {
  const KEY = 'mkey';
  const SALT = 'msalt';
  const sha = (s: string) => require('crypto').createHash('sha512').update(s).digest('hex');

  /** PayU's verify_payment answers from `known`; its posted result is signed the way PayU signs it. */
  function payu() {
    const ctx = setup();
    Object.assign(ctx.env, { PAYU_MERCHANT_KEY: KEY, PAYU_MERCHANT_SALT: SALT });
    const known: Record<string, any> = {};
    global.fetch = jest.fn(async (url: string, init: any) => {
      expect(url).toBe('https://test.payu.in/merchant/postservice.php?form=2');
      const id = new URLSearchParams(init.body).get('var1')!;
      return new Response(JSON.stringify({ transaction_details: { [id]: known[id] ?? { status: 'Not Found' } } }));
    }) as never;
    const started = async (row = 0) => ((await ctx.service.start(token(), row, 'https://askus.example', 'https://api.example/api')) as any).form;
    const posted = (f: Record<string, string>, status: string) => ({
      ...f, status,
      hash: sha([SALT, status, '', '', '', '', '', '', '', f.udf3, f.udf2, f.udf1, f.email, f.firstname, f.productinfo, f.amount, f.txnid, KEY].join('|')),
    });
    return { ...ctx, known, started, posted };
  }

  it('posts the saved amount with an honest description and a valid hash, never the salt', async () => {
    const { started } = payu();
    const { action, fields: f } = await started();
    expect(action).toBe('https://test.payu.in/_payment');
    expect(f.amount).toBe('9108.00');
    expect(f.productinfo).toBe('Motor insurance premium national TKT-1');
    expect(f.hash).toBe(sha(`${KEY}|${f.txnid}|9108.00|${f.productinfo}|C|${f.email}|${ID}|0|national||||||||${SALT}`));
    expect(JSON.stringify(f)).not.toContain(SALT);
    expect(f.txnid.length).toBeLessThanOrEqual(25);
    expect(f.surl).toContain('/public/payments/payu?return=');
  });

  it('records the payment once PayU confirms it', async () => {
    const { service, ticket, known, started, posted } = payu();
    const { fields: f } = await started(1);
    known[f.txnid] = { status: 'success', amt: '12803.00', udf1: ID, udf3: 'new india' };
    expect(await service.payuResult(posted(f, 'success'))).toBe(f.txnid);
    expect(await service.status(token(), f.txnid)).toMatchObject({ paid: true, amount: 12803 });
    expect(ticket.payment).toMatchObject({ paymentStatus: 'Paid', paymentMode: 'PayU', transactionId: f.txnid, amount: 12803, collectedAmount: 12803 });
    expect(ticket.activityLog).toHaveLength(1);
  });

  it('records nothing for a forged result, or one PayU does not confirm', async () => {
    const { service, ticket, known, started, posted } = payu();
    const { fields: f } = await started();
    expect(await service.payuResult({ ...posted(f, 'failure'), status: 'success' })).toBeNull();
    await service.payuResult(posted(f, 'success')); // genuine signature, but PayU has no such payment
    known[f.txnid] = { status: 'success', amt: '9108.00', udf1: 'another-work-item' };
    expect(await service.status(token(), f.txnid)).toEqual({ paid: false });
    expect(ticket.payment.paymentStatus).toBe('Pending');
  });
});
