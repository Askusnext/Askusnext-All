import { cashfreeSettings } from '../src/solutions/cashfree-config';
import { gatewayConfigured } from '../src/solutions/quotation-link';

describe('cashfree settings', () => {
  it('reads the Solutions names', () => {
    expect(cashfreeSettings({ CASHFREE_APP_ID: 'a', CASHFREE_SECRET_KEY: 's', CASHFREE_ENV: 'production' }))
      .toEqual({ appId: 'a', secret: 's', base: 'https://api.cashfree.com/pg', production: true });
    expect(cashfreeSettings({ CASHFREE_APP_ID: 'a', CASHFREE_SECRET_KEY: 's' })?.base).toBe('https://sandbox.cashfree.com/pg');
  });
  it('reads the names the taxi service uses', () => {
    const live = cashfreeSettings({ CASHFREE_PG_ENABLED: 'true', CASHFREE_PG_CLIENT_ID: 'c', CASHFREE_PG_CLIENT_SECRET: 'x', CASHFREE_PG_BASE_URL: 'https://api.cashfree.com' });
    expect(live).toEqual({ appId: 'c', secret: 'x', base: 'https://api.cashfree.com/pg', production: true });
    expect(cashfreeSettings({ CASHFREE_PG_CLIENT_ID: 'c', CASHFREE_PG_CLIENT_SECRET: 'x', CASHFREE_PG_BASE_URL: 'https://sandbox.cashfree.com/pg/' })?.production).toBe(false);
  });
  it('is off when a key is missing or the taxi switch says false', () => {
    expect(cashfreeSettings({ CASHFREE_APP_ID: 'a' })).toBeNull();
    expect(cashfreeSettings({ CASHFREE_PG_ENABLED: 'false', CASHFREE_PG_CLIENT_ID: 'c', CASHFREE_PG_CLIENT_SECRET: 'x' })).toBeNull();
  });
  it('tells the quotation page the gateway is available', () => {
    expect(gatewayConfigured({ CASHFREE_PG_CLIENT_ID: 'c', CASHFREE_PG_CLIENT_SECRET: 'x' })).toBe(true);
    expect(gatewayConfigured({})).toBe(false);
  });
});
