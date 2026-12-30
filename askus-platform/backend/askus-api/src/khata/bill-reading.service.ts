import { BadRequestException, Injectable } from '@nestjs/common';
import { setImmediate } from 'timers/promises';
import { Db, Row } from './common/db';
import { todayIST } from './common/util';
import { Ctx } from './access';
import { Cell, matcher, readBill } from './bill-reader';

const SAME_ITEM = 0.72, SAME_SHOP = 0.82;
/** A full A4 bill has about 5,000 letters. Far more is not a bill, and reading it would keep other shops waiting. */
const MOST_LETTERS = 25_000;

/** Fills in a purchase from the words on a photo, and matches them to what the shop already has. It saves nothing. */
@Injectable()
export class BillReadingService {
  constructor(private readonly db: Db) {}

  async read(c: Ctx, cells: Cell[]) {
    if (cells.reduce((n, cell) => n + cell.text.length, 0) > MOST_LETTERS) throw new BadRequestException('There is too much text for one bill. Take a photo of one page at a time.');
    const shop = (await this.db.one(`SELECT name, gstin, phone FROM khata.businesses WHERE id=$1`, [c.bid]))!;
    const r = readBill(cells, { ...(shop as { name: string; gstin: string | null; phone: string | null }), today: todayIST() });
    if (!r.lines.length && !r.referenceNo && r.totalPaise === null) throw new BadRequestException('Could not read this bill. Try again with the whole bill flat, close and in good light.');
    const supplier = await this.supplier(c, r);
    const items = await this.db.q(`SELECT id, name, hsn, unit, gst_bps, track_batches FROM khata.items WHERE business_id=$1 AND archived_at IS NULL AND kind='PRODUCT' LIMIT 10000`, [c.bid]);
    const find = matcher(items.map((i) => i.name));
    const lines = [];
    for (const l of r.lines.slice(0, 200)) {
      const best = find(l.name), item: Row | null = best.score >= SAME_ITEM ? items[best.at] : null;
      lines.push({ ...l, unit: l.unit ?? item?.unit ?? 'pcs', itemId: item?.id ?? null, itemName: item?.name ?? null, trackBatches: !!item?.trackBatches });
      await setImmediate(); // lets other shops' requests in between two lines
    }
    const warnings = [...r.warnings];
    if (!lines.length) warnings.push('No items could be read. Add them by hand; the rest is filled in.');
    if (supplier && r.referenceNo) {
      const twin = await this.db.one(`SELECT number FROM khata.bills WHERE business_id=$1 AND party_id=$2 AND type='PURCHASE' AND upper(reference_no)=upper($3) AND cancelled_at IS NULL LIMIT 1`, [c.bid, supplier.id, r.referenceNo]);
      if (twin) warnings.unshift(`You already saved ${supplier.name}'s bill ${r.referenceNo} as ${twin.number}.`);
    }
    return { ...r, lines, warnings, supplier };
  }
  private async supplier(c: Ctx, r: { supplierGstin: string | null; supplierMobile: string | null; supplierName: string | null }) {
    const all = await this.db.q(`SELECT id, name, gstin, mobile FROM khata.parties WHERE business_id=$1 AND type='SUPPLIER' AND archived_at IS NULL LIMIT 10000`, [c.bid]);
    let hit = (r.supplierGstin && all.find((p) => p.gstin === r.supplierGstin)) || (r.supplierMobile && all.find((p) => p.mobile === r.supplierMobile)) || null;
    if (!hit && r.supplierName) { const best = matcher(all.map((p) => p.name))(r.supplierName); if (best.score >= SAME_SHOP) hit = all[best.at]; }
    return hit ? { id: hit.id as string, name: hit.name as string } : null;
  }
}
