// Fills a second demo shop that uses batches, stock places, a price list, points, an order and an online shop.
// Development only: it logs in with the fixed test code. Usage: node scripts/khata-demo-pharmacy.mjs [mobile]
import { randomUUID } from 'node:crypto';

const BASE = process.env.API ?? 'http://localhost:4000/api/khata';
if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) throw new Error('This script only runs against a local server');
const mobile = process.argv[2] ?? '9876900001';
let token;
async function call(method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(j)}`);
  return j;
}
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const day = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

await call('POST', '/auth/request-otp', { mobile });
token = (await call('POST', '/auth/verify-otp', { mobile, code: '123456' })).accessToken;
if ((await call('GET', '/businesses')).some((b) => b.name === 'Meenakshi Medicals')) {
  console.log('This number already has the demo shop.');
  process.exit(0);
}
const shop = await call('POST', '/businesses', { name: 'Meenakshi Medicals', businessType: 'RETAILER', stateCode: '33', upiId: 'meenakshi@okbank', phone: mobile, address: '14 North Masi Street, Madurai' });
const s = (method, path, body) => call(method, `/businesses/${shop.id}${path}`, body);
await s('PATCH', '', { loyaltyEarnPaise: 10000, loyaltyValuePaise: 100, dailySummary: true, category: 'Medicines' });
const godown = await s('POST', '/locations', { name: 'Godown' });

// name, unit, sale price, purchase price, GST, has batches, HSN, category
const items = {};
for (const [name, unit, sale, buy, gstBps, trackBatches, hsn, category] of [
  ['Dolo 650 tablets', 'strip', 3000, 2350, 500, true, '30049099', 'Medicines'],
  ['ORS sachet, orange', 'pcs', 2200, 1600, 500, true, '30049099', 'Medicines'],
  ['Volini spray 60 g', 'pcs', 19500, 15200, 1200, true, '30049069', 'Medicines'],
  ['Surgical mask', 'pcs', 500, 210, 500, false, '63079090', 'Devices'],
  ['Dettol liquid 250 ml', 'pcs', 12800, 10400, 1800, false, '38089400', 'Personal care'],
  ['Baby soap', 'pcs', 6500, 4900, 1800, false, '34011190', 'Personal care'],
  ['Glucometer', 'pcs', 89900, 71000, 1200, false, '90271000', 'Devices'],
  ['Blood pressure check', 'visit', 5000, 0, 0, false, null, 'Services'],
]) items[name] = await s('POST', '/items', { name, unit, kind: buy ? 'PRODUCT' : 'SERVICE', salePricePaise: sale, purchasePricePaise: buy, gstBps, taxInclusive: true, trackBatches, hsn, category, lowStockMilli: buy ? 10000 : 0, reorderMilli: buy ? 50000 : 0, online: buy > 0 });
/** One bill line. With a cost it is a purchase before GST, otherwise a sale at the item's own price. */
const line = (name, qty, cost, extra) => {
  const i = items[name];
  return { itemId: i.id, name, hsn: i.hsn, unit: i.unit, qtyMilli: qty * 1000, pricePaise: cost ?? i.salePricePaise, gstBps: i.gstBps, taxInclusive: cost === undefined, ...extra };
};

const clinics = await s('POST', '/price-lists', { name: 'Clinics', items: [{ itemId: items['Dolo 650 tablets'].id, pricePaise: 2700 }, { itemId: items['Surgical mask'].id, pricePaise: 400 }] });
const customers = [];
for (const [name, number, tags] of [['Lakshmi Narayanan', '9876500011', ['regular']], ['Arogya Clinic', '9876500012', ['clinic', 'monthly']], ['Fathima Beevi', '9876500013', []], ['Senthil Kumar', '9876500014', ['regular']], ['Hotel Annapoorna', '9876500015', ['monthly']]])
  customers.push(await s('POST', '/parties', { type: 'CUSTOMER', name, mobile: number, tags, autoRemind: true, ...(name === 'Arogya Clinic' ? { priceListId: clinics.id } : {}) }));
const supplier = await s('POST', '/parties', { type: 'SUPPLIER', name: 'Vel Pharma Distributors', mobile: '9876500021' });

const bill = (body) => s('POST', '/bills', { clientId: randomUUID(), ...body });
await bill({ type: 'PURCHASE', partyId: supplier.id, billDate: day(-60), dueDate: day(-30), referenceNo: 'VP/2231', paidPaise: 500000, mode: 'ONLINE', lines: [
  line('Dolo 650 tablets', 60, 2350, { batchNo: 'DL2406', expiryDate: day(25) }), line('ORS sachet, orange', 80, 1600, { batchNo: 'OR11', expiryDate: day(300) }), line('Volini spray 60 g', 12, 15200, { batchNo: 'V902', expiryDate: day(500) }),
  line('Surgical mask', 300, 210), line('Dettol liquid 250 ml', 24, 10400), line('Baby soap', 36, 4900), line('Glucometer', 3, 71000),
] });
await bill({ type: 'PURCHASE', partyId: supplier.id, billDate: day(-20), referenceNo: 'VP/2390', paidPaise: 0, lines: [line('Dolo 650 tablets', 100, 2400, { batchNo: 'DL2511', expiryDate: day(400) })] });

// Eight weeks of sales: every third one is a walk-in, and every fourth customer pays at once.
const sells = ['Dolo 650 tablets', 'ORS sachet, orange', 'Dettol liquid 250 ml', 'Baby soap'];
for (let d = -56, n = 1; d <= 0; d += 2, n++) {
  const walkIn = n % 3 === 0, lines = [line(sells[n % 4], 1 + (n % 4))];
  if (n % 2) lines.push(line('Surgical mask', 5 + (n % 6)));
  if (n % 9 === 0) lines.push(line('Volini spray 60 g', 1));
  const paid = walkIn || n % 4 === 0, total = Math.round(lines.reduce((sum, l) => sum + (l.qtyMilli * l.pricePaise) / 1000, 0) / 100) * 100;
  await bill({ type: 'SALE', ...(walkIn ? {} : { partyId: customers[n % 5].id, dueDate: day(d + 15) }), billDate: day(d), paidPaise: paid ? total : 0, ...(paid ? { mode: n % 2 ? 'CASH' : 'ONLINE' } : {}), lines });
}
await s('POST', `/parties/${customers[1].id}/entries`, { clientId: randomUUID(), kind: 'GAVE', amountPaise: 245000, entryDate: day(-70), note: 'Old balance' });
await s('POST', `/parties/${customers[1].id}/notes`, { text: 'Asked for a monthly bill. Call them about the November dues.', followUpOn: today });
await s('POST', '/cash', { clientId: randomUUID(), direction: 'IN', amountPaise: 200000, category: 'Owner added money', entryDate: day(-60), mode: 'CASH' });
for (const [category, amountPaise, d, mode] of [['Rent', 150000, -27, 'ONLINE'], ['Electricity', 84000, -12, 'ONLINE'], ['Tea and food', 4500, 0, 'CASH']]) await s('POST', '/cash', { clientId: randomUUID(), direction: 'OUT', amountPaise, category, entryDate: day(d), mode });
await s('POST', '/transfers', { clientId: randomUUID(), fromLocationId: null, toLocationId: godown.id, moveDate: day(-10), note: 'Extra stock', lines: [{ itemId: items['Surgical mask'].id, qtyMilli: 100000 }] });
await s('POST', '/purchase-orders', { clientId: randomUUID(), partyId: supplier.id, orderDate: today, expectedDate: day(5), notes: 'Send before noon', lines: [line('Baby soap', 50, 4900), line('Glucometer', 5, 71000)].map(({ taxInclusive, ...l }) => l) });
await s('PUT', '/store', { slug: `meenakshi-${mobile.slice(-4)}`, enabled: true, headline: 'Medicines and daily needs, open 8 am to 10 pm', delivers: true, deliveryPaise: 0, minOrderPaise: 0 });
await s('POST', '/staff', { name: 'Kavitha M', mobile: '9876500031', salaryType: 'MONTHLY', salaryPaise: 1200000, joinedOn: day(-90) });
console.log(`Demo pharmacy ready. Log in with ${mobile} and code 123456.`);
