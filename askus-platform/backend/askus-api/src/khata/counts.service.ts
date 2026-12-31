import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Db, Row } from './common/db';
import { todayIST } from './common/util';
import { Ctx } from './access';
import { CoreService, isUnique, like } from './core.service';
import { CountDto, CountItemsQuery, CountLineDto } from './dto';
import { StockService } from './stock.service';

/**
 * Counting what is really on the shelf. For each item it remembers what the books said at the moment it was counted, and finishing
 * changes the stock by that difference. So the shop can keep selling while it counts.
 */
@Injectable()
export class CountsService {
  constructor(private readonly db: Db, private readonly core: CoreService, private readonly stock: StockService) {}

  private readonly HEAD = `SELECT s.id, s.location_id, l.name AS location_name, s.note, s.status, s.created_at, s.closed_at, m.name AS by_name,
      (SELECT count(*) FROM khata.stock_count_lines x WHERE x.count_id=s.id) AS counted_count, (SELECT count(*) FROM khata.stock_count_lines x WHERE x.count_id=s.id AND x.counted_milli<>x.seen_milli) AS differ_count,
      (SELECT COALESCE(round(sum((x.counted_milli-x.seen_milli)*i.purchase_price_paise/1000.0)),0)::bigint FROM khata.stock_count_lines x JOIN khata.items i ON i.id=x.item_id WHERE x.count_id=s.id) AS worth_paise
    FROM khata.stock_counts s LEFT JOIN khata.locations l ON l.id=s.location_id LEFT JOIN khata.members m ON m.business_id=s.business_id AND m.user_id=s.created_by WHERE s.business_id=$1`;
  list(c: Ctx) { return this.db.q(`${this.HEAD} AND s.status<>'DROPPED' ORDER BY s.status='OPEN' DESC, s.created_at DESC LIMIT 50`, [c.bid]); }
  private async head(c: Ctx, id: string): Promise<Row> {
    const s = await this.db.one(`${this.HEAD} AND s.id=$2`, [c.bid, id]);
    if (!s) throw new NotFoundException('This count was not found');
    return s;
  }
  /** One open count for each place. Asking again opens the one that is there. */
  async start(c: Ctx, d: CountDto) {
    if (d.locationId && !(await this.stock.locations(c)).some((l) => l.id === d.locationId)) throw new BadRequestException('Choose a stock location');
    try {
      const s = await this.db.insert('khata.stock_counts', { businessId: c.bid, locationId: d.locationId, note: d.note, createdBy: c.uid });
      await this.core.log(c, 'count.start', 'Started counting stock');
      return this.head(c, s.id);
    } catch (e) {
      if (!isUnique(e)) throw e;
      return this.head(c, (await this.db.one(`SELECT id FROM khata.stock_counts WHERE business_id=$1 AND location_id IS NOT DISTINCT FROM $2 AND status='OPEN'`, [c.bid, d.locationId ?? null]))!.id);
    }
  }
  async get(c: Ctx, id: string, q: CountItemsQuery) {
    const s = await this.head(c, id), open = s.status === 'OPEN';
    const rows = await this.db.q(`SELECT i.id, i.name, i.unit, i.barcode, i.sku, i.category, x.counted_milli, x.seen_milli, x.counted_at, m.name AS counted_by_name,
        COALESCE((SELECT sum(v.qty_milli) FROM khata.stock_levels v WHERE v.item_id=i.id AND v.location_id IS NOT DISTINCT FROM $3),0)::bigint AS stock_milli
      FROM khata.items i LEFT JOIN khata.stock_count_lines x ON x.item_id=i.id AND x.count_id=$2 LEFT JOIN khata.members m ON m.business_id=i.business_id AND m.user_id=x.counted_by
      WHERE i.business_id=$1 AND ${open ? `(x.item_id IS NOT NULL OR (i.archived_at IS NULL AND i.kind='PRODUCT'))` : 'x.item_id IS NOT NULL'} AND ($4::text IS NULL OR i.name ILIKE $4 OR i.sku ILIKE $4 OR i.barcode ILIKE $4 OR i.category ILIKE $4)
        AND ${q.show === 'left' ? 'x.item_id IS NULL' : q.show === 'done' ? 'x.item_id IS NOT NULL' : q.show === 'differ' ? 'x.counted_milli<>x.seen_milli' : 'true'}
      ORDER BY lower(i.name), i.id LIMIT 100 OFFSET $5`, [c.bid, id, s.locationId, like(q.q), q.offset ?? 0]);
    const total = open ? (await this.db.one(`SELECT count(*) AS item_count FROM khata.items WHERE business_id=$1 AND archived_at IS NULL AND kind='PRODUCT'`, [c.bid]))!.itemCount : s.countedCount;
    return { ...s, itemCount: total, rows };
  }
  private async open(c: Ctx, id: string, m: EntityManager) {
    const s = await this.db.one(`SELECT * FROM khata.stock_counts WHERE business_id=$1 AND id=$2 FOR UPDATE`, [c.bid, id], m);
    if (!s) throw new NotFoundException('This count was not found');
    if (s.status !== 'OPEN') throw new BadRequestException('This count is already closed');
    return s;
  }
  /** Writes one count. null takes it out again. */
  async set(c: Ctx, id: string, itemId: string, d: CountLineDto) {
    await this.db.tx(async (m) => {
      const s = await this.open(c, id, m);
      if (d.countedMilli === null) return void (await this.db.q(`DELETE FROM khata.stock_count_lines WHERE business_id=$1 AND count_id=$2 AND item_id=$3`, [c.bid, id, itemId], m));
      // Taking the item's lock first means no sale can slip in between reading its stock and saving the count.
      const i = await this.db.one(`SELECT kind FROM khata.items WHERE business_id=$1 AND id=$2 AND archived_at IS NULL FOR NO KEY UPDATE`, [c.bid, itemId], m);
      if (i?.kind !== 'PRODUCT') throw new BadRequestException('Choose an item that is kept in stock');
      await this.db.q(`INSERT INTO khata.stock_count_lines (business_id, count_id, item_id, seen_milli, counted_milli, counted_by) VALUES ($1,$2,$3, COALESCE((SELECT sum(qty_milli) FROM khata.stock_levels WHERE item_id=$3 AND location_id IS NOT DISTINCT FROM $4),0), $5, $6)
        ON CONFLICT (count_id, item_id) DO UPDATE SET seen_milli=EXCLUDED.seen_milli, counted_milli=EXCLUDED.counted_milli, counted_by=EXCLUDED.counted_by, counted_at=now()`, [c.bid, id, itemId, s.locationId, d.countedMilli, c.uid], m);
    });
    return this.db.one(`SELECT i.id, x.counted_milli, x.seen_milli FROM khata.items i LEFT JOIN khata.stock_count_lines x ON x.item_id=i.id AND x.count_id=$2 WHERE i.business_id=$1 AND i.id=$3`, [c.bid, id, itemId]);
  }
  async finish(c: Ctx, id: string) {
    await this.db.tx(async (m) => {
      const s = await this.open(c, id, m);
      const lines = await this.db.q(`SELECT item_id, (counted_milli-seen_milli)::bigint AS off_milli FROM khata.stock_count_lines WHERE business_id=$1 AND count_id=$2 ORDER BY item_id`, [c.bid, id], m);
      if (!lines.length) throw new BadRequestException('Count at least one item first');
      const off = lines.filter((l) => l.offMilli);
      if (off.length) await this.stock.move(c, m, off.map((l) => ({ itemId: l.itemId, locationId: s.locationId, qtyMilli: l.offMilli, reason: l.offMilli > 0 ? 'IN' : 'OUT', note: 'Stock count', moveDate: todayIST() })));
      await this.db.q(`UPDATE khata.stock_counts SET status='DONE', closed_by=$2, closed_at=now(), updated_at=now() WHERE id=$1`, [id, c.uid], m);
      await this.core.log(c, 'count.finish', `Counted ${lines.length} items${off.length ? ` and corrected ${off.length}` : ', all as in the books'}`, m);
    });
    return this.head(c, id);
  }
  async drop(c: Ctx, id: string) {
    await this.db.tx(async (m) => { await this.open(c, id, m); await this.db.q(`UPDATE khata.stock_counts SET status='DROPPED', closed_by=$2, closed_at=now(), updated_at=now() WHERE id=$1`, [id, c.uid], m); await this.core.log(c, 'count.drop', 'Stopped a stock count without changing anything', m); });
    return this.list(c);
  }
}
