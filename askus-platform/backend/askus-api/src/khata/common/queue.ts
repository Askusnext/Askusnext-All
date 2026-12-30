import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Db, Row } from './db';

/** Work to do outside the request. Rows live in Postgres, so a job is saved in the same transaction as what caused it. */
@Injectable()
export class Queue {
  constructor(private readonly db: Db) {}
  /** The same `key` is only ever queued once. */
  add(kind: string, payload: Row, o: { bid?: string; key?: string } = {}, m?: EntityManager) {
    return this.db.q(`INSERT INTO khata.jobs (kind, payload, business_id, dedupe_key) VALUES ($1,$2,$3,$4) ON CONFLICT (dedupe_key) DO NOTHING`, [kind, payload, o.bid ?? null, o.key ?? null], m);
  }
  /** Tells everyone in the shop with a permission, or one person. It also goes to their phones, once this is saved. */
  async notify(bid: string, n: { kind: string; title: string; body?: string; link?: string } & ({ permission: string } | { userId: string }), m?: EntityManager) {
    const row = await this.db.insert('khata.notifications', { businessId: bid, permission: '', ...n, title: n.title.slice(0, 120), body: n.body?.slice(0, 500) }, m);
    await this.add('push', { id: row.id }, { bid, key: `push:${row.id}` }, m);
  }
}
