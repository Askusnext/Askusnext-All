import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Db, Row, shopScope } from './common/db';
import { Queue } from './common/queue';
import { Ctx } from './access';
import { CoreService } from './core.service';
import { RatingAnswerDto, RatingDto } from './dto';

/** Only people who really bought something can rate: through the link of a finished order, or a customer's own statement link. */
@Injectable()
export class RatingsService {
  constructor(private readonly db: Db, private readonly core: CoreService, private readonly queue: Queue) {}

  async fromOrder(token: string, d: RatingDto) {
    const o = /^[0-9a-f]{36}$/.test(token) ? await this.db.one(`SELECT o.id, o.business_id, o.name, o.number, o.status FROM khata.store_orders o JOIN khata.businesses b ON b.id=o.business_id WHERE o.track_token=$1 AND b.deleted_at IS NULL`, [token]) : undefined;
    if (!o) throw new NotFoundException('Order not found');
    if (o.status !== 'DONE') throw new ForbiddenException('You can rate the order once it is finished');
    return this.save(o.businessId, { storeOrderId: o.id }, o.name, o.number, d);
  }
  async fromStatement(token: string, d: RatingDto, pin?: string) {
    const p = await this.core.openLink(token, pin);
    return shopScope.run(p.businessId, async () => {
      const party = await this.db.one(`SELECT type FROM khata.parties WHERE business_id=$1 AND id=$2 AND last_entry_at IS NOT NULL`, [p.businessId, p.id]);
      if (party?.type !== 'CUSTOMER') throw new ForbiddenException('Only customers of this shop can rate it');
      return this.save(p.businessId, { partyId: p.id }, p.name, null, d);
    });
  }
  private save(bid: string, from: { storeOrderId: string } | { partyId: string }, name: string, about: string | null, d: RatingDto) {
    return shopScope.run(bid, () => this.db.tx(async (m) => {
      const col = 'partyId' in from ? 'party_id' : 'store_order_id', id = Object.values(from)[0];
      // New words are shown again and answered again; the shop's answer belonged to the old ones.
      const r = (await this.db.one(`INSERT INTO khata.ratings AS r (business_id, ${col}, name, stars, text) VALUES ($1,$2,$3,$4,$5)
        ON CONFLICT (${col}) ${col === 'party_id' ? 'WHERE party_id IS NOT NULL ' : ''}DO UPDATE SET stars=$4, text=$5, updated_at=now(), reply=CASE WHEN r.text IS NOT DISTINCT FROM $5 THEN r.reply END, hidden=r.hidden AND r.text IS NOT DISTINCT FROM $5
        RETURNING stars, text, reply, (xmax=0) AS fresh`, [bid, id, name, d.stars, d.text ?? null], m))!;
      if (r.fresh) await this.queue.notify(bid, { kind: 'RATING', permission: 'shop', title: `${name} gave you ${d.stars} ${d.stars === 1 ? 'star' : 'stars'}`, body: d.text ?? (about ? `For order ${about}` : undefined), link: '/app/ratings' }, m);
      return { stars: r.stars, text: r.text, reply: r.reply };
    }));
  }
  /** What this person said before, to show beside the stars. */
  mine(from: { storeOrderId: string } | { partyId: string }) {
    return this.db.one(`SELECT stars, text, reply FROM khata.ratings WHERE ${'partyId' in from ? 'party_id' : 'store_order_id'}=$1`, [Object.values(from)[0]]);
  }

  private async sum(bid: string): Promise<Row> {
    const by = await this.db.q(`SELECT stars, count(*) AS n_count FROM khata.ratings WHERE business_id=$1 GROUP BY 1`, [bid]);
    const count = by.reduce((s, r) => s + r.nCount, 0);
    return { count, average: count ? Math.round((by.reduce((s, r) => s + r.stars * r.nCount, 0) / count) * 10) / 10 : null, stars: [5, 4, 3, 2, 1].map((n) => ({ stars: n, count: by.find((r) => r.stars === n)?.nCount ?? 0 })) };
  }
  async list(c: Ctx, offset = 0): Promise<Row> {
    return { ...(await this.sum(c.bid)), rows: await this.db.q(`SELECT r.id, r.name, r.stars, r.text, r.reply, r.hidden, r.updated_at, r.party_id, r.store_order_id, o.number AS order_number FROM khata.ratings r LEFT JOIN khata.store_orders o ON o.id=r.store_order_id WHERE r.business_id=$1 ORDER BY r.updated_at DESC, r.id LIMIT 50 OFFSET $2`, [c.bid, offset]) };
  }
  async answer(c: Ctx, id: string, d: RatingAnswerDto) {
    const r = await this.db.one(`UPDATE khata.ratings SET reply=CASE WHEN $3 THEN $4 ELSE reply END, hidden=COALESCE($5, hidden) WHERE business_id=$1 AND id=$2 RETURNING name, stars, hidden`, [c.bid, id, d.reply !== undefined, d.reply ?? null, d.hidden ?? null]);
    if (!r) throw new NotFoundException('Rating not found');
    await this.core.log(c, 'rating.answer', d.hidden === undefined ? `Answered the rating of ${r.name}` : `${d.hidden ? 'Hid' : 'Showed'} the words of ${r.name}'s rating`);
    return this.list(c);
  }
  /** For the online shop. The stars count everyone, also those whose words the shop hid, so the average stays honest. */
  async open(bid: string): Promise<Row | null> {
    const { count, average } = await this.sum(bid);
    if (!count) return null;
    const rows = await this.db.q(`SELECT name, stars, text, reply, (updated_at AT TIME ZONE 'Asia/Kolkata')::date AS rated_on FROM khata.ratings WHERE business_id=$1 AND NOT hidden AND text IS NOT NULL ORDER BY updated_at DESC LIMIT 20`, [bid]);
    return { count, average, rows: rows.map((r) => ({ ...r, name: String(r.name).split(/\s+/)[0] })) };
  }
}
