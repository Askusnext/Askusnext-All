import { BadRequestException, CanActivate, ExecutionContext, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Db, Row, shopScope } from './common/db';
import { Queue } from './common/queue';
import { AuthUser, AuthedRequest, KhataLogin } from './login';
import { Ctx } from './access';
import { CoreService } from './core.service';
import { TicketDto, TicketMessageDto } from './dto';

/** Only the numbers in KHATA_SUPPORT_MOBILES. Checked on every request, so taking a number out works at once. */
@Injectable()
export class SupportGuard implements CanActivate {
  constructor(private readonly identity: KhataLogin) {}
  async canActivate(ctx: ExecutionContext) {
    const me = await this.identity.me(ctx.switchToHttp().getRequest<AuthedRequest>().user.id);
    if (!me?.support) throw new ForbiddenException('Only Askus support can open this');
    return true;
  }
}

@Injectable()
export class SupportService {
  constructor(private readonly db: Db, private readonly core: CoreService, private readonly queue: Queue) {}

  // ── For the shop ──
  /** Each person sees what they asked; someone who manages the shop sees all of it. */
  tickets(c: Ctx) {
    return this.db.q(`SELECT t.id, t.ticket_no, t.topic, t.subject, t.status, t.created_at, t.updated_at, m.name AS by_name FROM khata.tickets t LEFT JOIN khata.members m ON m.business_id=t.business_id AND m.user_id=t.opened_by
      WHERE t.business_id=$1 AND ($3 OR t.opened_by=$2) ORDER BY (t.status='CLOSED'), t.updated_at DESC LIMIT 200`, [c.bid, c.uid, c.can.includes('shop')]);
  }
  private async mine(c: Ctx, id: string) {
    const t = await this.db.one(`SELECT * FROM khata.tickets WHERE business_id=$1 AND id=$2 AND ($4 OR opened_by=$3)`, [c.bid, id, c.uid, c.can.includes('shop')]);
    if (!t) throw new NotFoundException('Ticket not found');
    return t;
  }
  private messages(bid: string, id: string) {
    return this.db.q(`SELECT x.id, x.from_support, x.text, x.file_id, x.created_at, m.name AS by_name FROM khata.ticket_messages x LEFT JOIN khata.members m ON m.business_id=x.business_id AND m.user_id=x.user_id AND NOT x.from_support WHERE x.business_id=$1 AND x.ticket_id=$2 ORDER BY x.id LIMIT 500`, [bid, id]);
  }
  async ticket(c: Ctx, id: string): Promise<Row> {
    return { ...(await this.mine(c, id)), messages: await this.messages(c.bid, id) };
  }
  async open(c: Ctx, d: TicketDto) {
    if (d.fileId) await this.core.requireFile(c, d.fileId);
    const open = await this.db.one(`SELECT count(*) AS n_count FROM khata.tickets WHERE business_id=$1 AND status='OPEN'`, [c.bid]);
    if (open!.nCount >= 20) throw new BadRequestException('Twenty of your questions are still waiting for an answer. Add to one of those instead.');
    const id = await this.db.tx(async (m) => {
      const t = await this.db.insert('khata.tickets', { businessId: c.bid, topic: d.topic, subject: d.subject, openedBy: c.uid }, m);
      const x = await this.db.insert('khata.ticket_messages', { businessId: c.bid, ticketId: t.id, userId: c.uid, text: d.text, fileId: d.fileId }, m);
      await this.queue.add('ticket', { id: x.id }, { bid: c.bid, key: `ticket:${x.id}` }, m);
      return t.id as string;
    });
    return this.ticket(c, id);
  }
  /** Writing to a closed ticket opens it again. */
  async write(c: Ctx, id: string, d: TicketMessageDto) {
    await this.mine(c, id);
    if (d.fileId) await this.core.requireFile(c, d.fileId);
    await this.db.tx(async (m) => {
      const x = await this.db.insert('khata.ticket_messages', { businessId: c.bid, ticketId: id, userId: c.uid, text: d.text, fileId: d.fileId }, m);
      await this.queue.add('ticket', { id: x.id }, { bid: c.bid, key: `ticket:${x.id}` }, m);
      await this.db.q(`UPDATE khata.tickets SET status='OPEN', updated_at=now() WHERE id=$1`, [id], m);
    });
    return this.ticket(c, id);
  }
  async close(c: Ctx, id: string) {
    await this.mine(c, id);
    await this.db.q(`UPDATE khata.tickets SET status='CLOSED', updated_at=now() WHERE id=$1`, [id]);
    return this.ticket(c, id);
  }

  // ── For Askus support. They see the ticket and how to call the shop, never the shop's books. ──
  all(status?: string) {
    return this.db.q(`SELECT t.id, t.ticket_no, t.topic, t.subject, t.status, t.created_at, t.updated_at, b.name AS shop_name, m.name AS by_name FROM khata.tickets t JOIN khata.businesses b ON b.id=t.business_id LEFT JOIN khata.members m ON m.business_id=t.business_id AND m.user_id=t.opened_by
      WHERE ($1::text IS NULL OR t.status=$1) ORDER BY CASE t.status WHEN 'OPEN' THEN 0 WHEN 'ANSWERED' THEN 1 ELSE 2 END, CASE WHEN t.status='OPEN' THEN t.updated_at END, t.updated_at DESC LIMIT 300`, [['OPEN', 'ANSWERED', 'CLOSED'].includes(status ?? '') ? status : null]);
  }
  async one(id: string): Promise<Row> {
    const t = await this.db.one(`SELECT t.*, b.name AS shop_name, m.name AS by_name, m.mobile AS by_mobile FROM khata.tickets t JOIN khata.businesses b ON b.id=t.business_id LEFT JOIN khata.members m ON m.business_id=t.business_id AND m.user_id=t.opened_by WHERE t.id=$1`, [id]);
    if (!t) throw new NotFoundException('Ticket not found');
    return { ...t, messages: await this.messages(t.businessId, id) };
  }
  async answer(u: AuthUser, id: string, text: string) {
    const t = await this.one(id);
    await shopScope.run(t.businessId, () => this.db.tx(async (m) => {
      await this.db.insert('khata.ticket_messages', { businessId: t.businessId, ticketId: id, fromSupport: true, userId: u.id, text }, m);
      await this.db.q(`UPDATE khata.tickets SET status='ANSWERED', updated_at=now() WHERE id=$1`, [id], m);
      await this.queue.notify(t.businessId, { kind: 'SUPPORT', userId: t.openedBy, title: `Askus answered: ${t.subject}`, body: text.slice(0, 200), link: `/app/help?id=${id}` }, m);
    }));
    return this.one(id);
  }
  async finish(id: string) {
    await this.one(id);
    await this.db.q(`UPDATE khata.tickets SET status='CLOSED', updated_at=now() WHERE id=$1`, [id]);
    return this.one(id);
  }
  /** Only a picture sent with this ticket. */
  async file(id: string, fileId: string) {
    const x = await this.db.one(`SELECT business_id FROM khata.ticket_messages WHERE ticket_id=$1 AND file_id=$2 LIMIT 1`, [id, fileId]);
    if (!x) throw new NotFoundException('File not found');
    return this.core.file({ bid: x.businessId }, fileId);
  }
}
