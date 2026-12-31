// Fills a demo shop through the API. Development only: it logs in with the fixed test code.
// Usage: node scripts/khata-demo.mjs
const BASE = process.env.API ?? 'http://localhost:4000/api/khata';
if (!/^http:\/\/(localhost|127\.0\.0\.1)[:/]/.test(BASE)) throw new Error('This script only runs against a local server');
const mobile = '9999900001';
let token;
async function call(method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  const j = await r.json().catch(() => null);
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${JSON.stringify(j)}`);
  return j;
}
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
const ago = (n) => new Date(Date.parse(`${today}T00:00:00Z`) - n * 864e5).toISOString().slice(0, 10);

await call('POST', '/auth/request-otp', { mobile });
token = (await call('POST', '/auth/verify-otp', { mobile, code: '123456' })).accessToken;
await call('PATCH', '/auth/me', { fullName: 'Demo Owner' });
const shop = await call('POST', '/businesses', { name: 'Sri Murugan Stores', category: 'Grocery', address: '12 Bazaar Street, Madurai', stateCode: '33', gstin: '33ABCDE1234F1Z5', upiId: 'demo@upi', invoiceTerms: 'Goods once sold can be exchanged within 7 days.' });
const s = (m, p, b) => call(m, `/businesses/${shop.id}${p}`, b);
const party = (type, name, mob, extra = {}) => s('POST', '/parties', { type, name, mobile: mob, ...extra });
const [lakshmi, kumar, anita, hotel, mill] = await Promise.all([
  party('CUSTOMER', 'Lakshmi', '9800000001', { openingPaise: 45000, dueDate: ago(2) }), party('CUSTOMER', 'முத்துக்குமார்', '9800000002', { creditLimitPaise: 100000 }),
  party('CUSTOMER', 'अनीता शर्मा', '9800000003'), party('CUSTOMER', 'Annapoorna Mess', '9800000004', { stateCode: '32', dueDate: ago(-5) }), party('SUPPLIER', 'Thanjavur Rice Mill', '9800000005', { gstin: '33PQRSX5678K1Z2' }),
]);
const item = (name, unit, buy, sell, gstBps, opening, low, hsn) => s('POST', '/items', { name, unit, purchasePricePaise: buy, salePricePaise: sell, gstBps, openingMilli: opening * 1000, lowStockMilli: low * 1000, hsn });
const [rice, oil, soap] = await Promise.all([item('Ponni rice', 'kg', 4800, 5800, 500, 120, 25, '1006'), item('Groundnut oil', 'l', 16500, 19000, 500, 6, 10, '1508'), item('Bath soap', 'pcs', 2800, 3500, 1800, 80, 20, '3401'), s('POST', '/items', { kind: 'SERVICE', name: 'Home delivery', unit: 'trip', salePricePaise: 4000 })]);
const line = (i, q) => ({ itemId: i.id, name: i.name, unit: i.unit, hsn: i.hsn, qtyMilli: q * 1000, pricePaise: i.salePricePaise, gstBps: i.gstBps });
for (const [p, kind, amt, d, note, mode] of [[lakshmi, 'GAVE', 32050, 12, 'Rice and dal'], [kumar, 'GAVE', 84000, 11, 'Monthly provisions'], [lakshmi, 'GOT', 20000, 9, 'Paid', 'CASH'], [anita, 'GAVE', 15500, 8, 'Vegetables'], [kumar, 'GOT', 50000, 6, 'GPay', 'ONLINE'], [kumar, 'GAVE', 92500, 4, 'Festival order'], [anita, 'GOT', 25000, 3, 'Advance', 'CASH'], [lakshmi, 'GAVE', 12000, 1, 'Notebooks'], [mill, 'GOT', 480000, 10, 'Rice, 100 kg'], [mill, 'GAVE', 300000, 5, 'Part payment', 'ONLINE']])
  await s('POST', `/parties/${p.id}/entries`, { kind, amountPaise: amt, entryDate: ago(d), note, mode });
await s('POST', '/bills', { type: 'SALE', partyId: hotel.id, billDate: ago(3), dueDate: ago(-5), paidPaise: 100000, mode: 'ONLINE', lines: [line(rice, 25), line(oil, 2)] });
await s('POST', '/bills', { type: 'SALE', billDate: today, paidPaise: 41300, mode: 'CASH', lines: [line(soap, 10)] });
await s('POST', '/cash', { direction: 'OUT', mode: 'CASH', amountPaise: 9500, entryDate: ago(1), category: 'Tea and food' });
await s('POST', '/cash', { direction: 'IN', mode: 'CASH', amountPaise: 500000, entryDate: ago(13), category: 'Owner added money' });
const arun = await s('POST', '/staff', { name: 'Arun', mobile: '9800000011', salaryType: 'MONTHLY', salaryPaise: 1400000, joinedOn: ago(40) });
await s('POST', '/staff', { name: 'Selvi', salaryType: 'DAILY', salaryPaise: 55000, joinedOn: ago(10) });
await s('POST', '/staff/attendance', { dayDate: ago(4), marks: [{ employeeId: arun.id, status: 'ABSENT' }] });
console.log(`Demo shop ready. Log in with ${mobile} and code 123456.`);
