import { Cell, alike, dayOf, goodGstin, numberOf, readBill } from '../../src/khata/bill-reader';

/** A page of text boxes: each row is [text, x] pairs, about as wide as the words are in print. */
const page = (rows: ([string, number] | [string, number, number])[][], step = 40): Cell[] => rows.flatMap((r, i) => r.map(([text, x, h = 16]) => ({ text, x, y: 20 + i * step, w: text.length * 8, h })));
const own = { name: 'My Shop', gstin: '33ABCDE1234F1Z5', phone: '+919999900001', today: '2026-07-20' };
const brief = (r: ReturnType<typeof readBill>) => r.lines.map((l) => [l.name, l.qtyMilli / 1000, l.pricePaise / 100, l.gstBps / 100]);
/** The 15th character of a GSTIN follows from the first 14. */
const gstin = (first: string) => [...'0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((x) => first + x).find(goodGstin)!;

describe('reading a supplier\'s bill', () => {
  it('reads a GST invoice with split tax and headings two lines high', () => {
    const g = gstin('33AAACB1234C1Z');
    const r = readBill(page([
      [['TAX INVOICE', 400]],
      [['BALAJI AGENCIES', 300, 28]],
      [['12, Bazaar Street, Madurai', 300]],
      [[`GSTIN: ${g.replace('0', 'O')}`, 20], ['Ph: 98422 11223', 600]],
      [['Invoice No.', 20], ['BA/2627/0412', 160], ['Dated', 600], ['05-Jul-2026', 700]],
      [['Buyer', 20]],
      [['My Shop', 20], ['GSTIN: 33ABCDE1234F1Z5', 300]],
      [['Sl', 10], ['Description of Goods', 60], ['HSN/SAC', 330], ['GST', 430], ['Quantity', 500], ['Rate', 610], ['per', 690], ['Amount', 780]],
      [['No.', 10], ['Rate', 430]],
      [['1', 10], ['Surf Excel 1kg', 60], ['34022010', 330], ['18%', 430], ['10 Pcs', 500], ['210.00', 610], ['Pcs', 690], ['2,100.00', 780]],
      [['2', 10], ['Aashirvaad Atta 5kg', 60], ['1101', 330], ['5%', 430], ['4 Bag', 500], ['245.50', 610], ['Bag', 690], ['982.00', 780]],
      [['Sub Total', 610], ['3,082.00', 780]],
      [['CGST', 610], ['213.55', 780]], [['SGST', 610], ['213.55', 780]],
      [['Round Off', 610], ['-0.10', 780]],
      [['Grand Total', 610], ['3,509.00', 780]],
      [['Rupees Three thousand five hundred nine only', 20]],
    ]), own);
    expect(r).toMatchObject({ supplierName: 'BALAJI AGENCIES', supplierGstin: g, supplierMobile: '+919842211223', referenceNo: 'BA/2627/0412', billDate: '2026-07-05', totalPaise: 350900, warnings: [] });
    expect(brief(r)).toEqual([['Surf Excel 1kg', 10, 210, 18], ['Aashirvaad Atta 5kg', 4, 245.5, 5]]);
    expect(r.lines.map((l) => [l.hsn, l.unit, l.taxInclusive])).toEqual([['34022010', 'pcs', false], ['1101', 'bag', false]]);
  });
  it('reads a medicine bill with batches, expiry and a discount', () => {
    const r = readBill(page([
      [['CITY PHARMA DISTRIBUTORS', 200, 26]],
      [['Bill No : 7781', 20], ['Date : 12/07/26', 600]],
      [['Particulars', 20], ['Pack', 260], ['Batch', 330], ['Exp', 430], ['MRP', 500], ['Qty', 570], ['Rate', 640], ['Disc%', 720], ['GST%', 800], ['Amount', 880]],
      [['DOLO 650 TAB', 20], ['15S', 260], ['DL2291', 330], ['08/28', 430], ['33.60', 500], ['20', 570], ['24.00', 640], ['5', 720], ['12', 800], ['456.00', 880]],
      [['CROCIN SYRUP', 20], ['60ML', 260], ['CR88A', 330], ['Feb-27', 430], ['52.00', 500], ['6', 570], ['40.00', 640], ['0', 720], ['12', 800], ['240.00', 880]],
      [['Net Amount', 640], ['779.52', 880]],
    ]), own);
    expect(brief(r)).toEqual([['DOLO 650 TAB', 20, 24, 12], ['CROCIN SYRUP', 6, 40, 12]]);
    expect(r.lines.map((l) => [l.batchNo, l.expiryDate, l.discountPaise])).toEqual([['DL2291', '2028-08-31', 2400], ['CR88A', '2027-02-28', 0]]);
    expect(r).toMatchObject({ referenceNo: '7781', billDate: '2026-07-12', totalPaise: 77952, warnings: [] });
  });
  it('reads a plain cash bill without headings', () => {
    const r = readBill(page([
      [['Murugan Stores', 100, 24]], [['14.07.2026', 300]],
      [['Sugar', 20], ['5', 200], ['44', 280], ['220', 360]],
      [['Toor dal', 20], ['2 kg', 200], ['160', 280], ['320', 360]],
      [['Total', 20], ['540', 360]],
    ]), own);
    expect(brief(r)).toEqual([['Sugar', 5, 44, 0], ['Toor dal', 2, 160, 0]]);
    expect(r).toMatchObject({ supplierName: 'Murugan Stores', billDate: '2026-07-14', totalPaise: 54000, supplierGstin: null, warnings: [] });
  });
  it('takes the GST rate from the foot of the bill, and knows prices that already include it', () => {
    const rows = (total: string): Cell[] => page([
      [['Item', 20], ['Qty', 300], ['Price', 400], ['Amount', 520]],
      [['Kettle', 20], ['2', 300], ['500.00', 400], ['1000.00', 520]],
      [['CGST @ 9%', 300], ['90.00', 520]], [['SGST @ 9%', 300], ['90.00', 520]],
      [['Total', 300], [total, 520]],
    ]);
    expect(readBill(rows('1180.00'), own).lines[0]).toMatchObject({ gstBps: 1800, taxInclusive: false });
    expect(readBill(rows('1000.00'), own).lines[0]).toMatchObject({ gstBps: 1800, taxInclusive: true });
  });
  it('points out what does not add up instead of guessing', () => {
    const r = readBill(page([
      [['Item', 20], ['Qty', 300], ['Rate', 400], ['Amount', 520]],
      [['Oil 1 ltr', 20], ['7', 300], ['130.00', 400], ['1300.00', 520]],
      [['Salt', 20], ['10', 300], ['20.00', 400], ['200.00', 520]],
      [['Total', 300], ['1500.00', 520]],
    ]), own);
    expect(r.lines.map((l) => l.doubtful)).toEqual([true, false]);
    expect(r.warnings).toHaveLength(2);
    // Dates that cannot be right are left empty.
    expect(readBill(page([[['Date: 05/07/2036', 20]], [['Item', 20], ['Qty', 300], ['Rate', 400]], [['Salt', 20], ['1', 300], ['20', 400]]]), own).billDate).toBeNull();
  });
  it('copes with columns read as one piece, a long name on two lines, and a crooked row', () => {
    const cells = page([
      [['Item', 20], ['Qty', 300], ['Rate', 400], ['Amount', 520]],
      [['Britannia Good Day', 20], ['12', 300], ['25.00', 400], ['300.00', 520]],
      [['Cashew Cookies', 20]],
      [['Pen blue', 20], ['50 4.00 200.00', 300]],
      [['Total', 300], ['500.00', 520]],
    ]);
    cells[10].w = 280; // as wide as it is in print
    cells[5].y += 3; cells[6].y -= 2;
    expect(brief(readBill(cells, own))).toEqual([['Britannia Good Day Cashew Cookies', 12, 25, 0], ['Pen blue', 50, 4, 0]]);
  });
  it('never breaks on junk', () => {
    for (const cells of [[], page([[['', 1]]]), page([[['₹₹₹', 1], ['%%%', 50]]]), page([[['Qty Rate Amount', 1]], [['x', 1]]]), Array.from({ length: 400 }, (_, i) => ({ text: String.fromCharCode(33 + (i % 90)).repeat(1 + (i % 7)), x: (i * 37) % 900, y: (i * 53) % 1200, w: 10 + (i % 60), h: 5 + (i % 20) }))]) expect(() => readBill(cells, own)).not.toThrow();
  });
});

it('understands numbers, days and names the way bills write them', () => {
  expect(['₹1,250.00', 'Rs. 1250/-', '1.250.00', '12,50,000', '38,50', 'l0O', '.50', '1,250'].map(numberOf)).toEqual([1250, 1250, 1250, 1250000, 38.5, 100, 0.5, 1250]);
  expect(['ABC', '', '-', '12-07'].map(numberOf)).toEqual([null, null, null, null]);
  expect(['5/7/26', '05 Jul 2026', '2026-07-05', '5-July-26', '31/02/2026', 'x'].map(dayOf)).toEqual(['2026-07-05', '2026-07-05', '2026-07-05', '2026-07-05', null, null]);
  expect(alike('SURF EXCEL 1KG', 'Surf Excel 1 kg')).toBeGreaterThan(0.95);
  expect(alike('Medimix soap 125gm', 'Medimix soap 75 g')).toBeLessThan(0.72);
  expect(alike('Colgate', 'Pepsodent')).toBeLessThan(0.4);
});
