import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Db, Row } from './common/db';
import { Queue } from './common/queue';
import { rupees } from './common/util';
import { Ctx, allowed } from './access';
import { BILL_LABEL, BillsService } from './bills.service';
import { CoreService, isUnique } from './core.service';
import { ApprovalDto, BillDto, PurchaseOrderDto } from './dto';
import { OrdersService } from './orders.service';

/** What was asked for, whole, so that approving it does exactly that and nothing the approver did not see. */
interface Asked { title: string; reason: string; amountPaise: number; payload: Row; billId?: string }

/**
 * Someone without the right to do a thing alone can ask. The request waits until a person who may approve says yes,
 * and is then carried out in the name of whoever asked, with every usual check on stock and amounts.
 */
@Injectable()
export class ApprovalsService {
  constructor(private readonly db: Db, private readonly core: CoreService, private readonly bills: BillsService, private readonly orders: OrdersService, private readonly queue: Queue) {}

  async list(c: Ctx) {
    const rows = await this.db.q(`SELECT a.id, a.kind, a.title, a.reason, a.note, a.amount_paise, a.payload, a.bill_id, a.purchase_order_id, a.status, a.created_at, a.decided_at, a.answer, a.asked_by=$2 AS mine, x.name AS asked_by_name, y.name AS decided_by_name, b.number AS bill_number
      FROM khata.approvals a LEFT JOIN khata.members x ON x.business_id=a.business_id AND x.user_id=a.asked_by LEFT JOIN khata.members y ON y.business_id=a.business_id AND y.user_id=a.decided_by LEFT JOIN khata.bills b ON b.id=a.bill_id
      WHERE a.business_id=$1 AND ($3 OR a.asked_by=$2) ORDER BY (a.status='WAITING') DESC, a.created_at DESC LIMIT 200`, [c.bid, c.uid, c.can.includes('approve')]);
    return { canApprove: c.can.includes('approve'), waiting: rows.filter((r) => r.status === 'WAITING').length, rows };
  }

  async ask(c: Ctx, d: ApprovalDto) {
    const a = await this.describe(c, d);
    if (!a) throw new BadRequestException('This does not need approval. Save it as usual.');
    try {
      return await this.db.tx(async (m) => {
        const open = await this.db.one(`SELECT count(*) AS n_count FROM khata.approvals WHERE business_id=$1 AND asked_by=$2 AND status='WAITING'`, [c.bid, c.uid], m);
        if (open!.nCount >= 50) throw new BadRequestException('Fifty of your requests are still waiting. Take some back first.');
        const r = await this.db.insert('khata.approvals', { businessId: c.bid, clientId: d.clientId, kind: d.kind, title: a.title.slice(0, 200), reason: a.reason.slice(0, 200), note: d.note, amountPaise: a.amountPaise, payload: JSON.stringify(a.payload), billId: a.billId, askedBy: c.uid }, m);
        await this.queue.notify(c.bid, { kind: 'APPROVAL', permission: 'approve', title: `${c.name} asks: ${a.title}`, body: [a.reason, d.note].filter(Boolean).join(' '), link: '/app/approvals' }, m);
        await this.core.log(c, 'approval.ask', `Asked for approval: ${a.title}`, m);
        return { id: r.id as string, status: 'WAITING' };
      });
    } catch (e) {
      const saved = d.clientId && isUnique(e) ? await this.db.one(`SELECT id, status FROM khata.approvals WHERE business_id=$1 AND client_id=$2`, [c.bid, d.clientId]) : undefined;
      if (saved) return saved;
      throw e;
    }
  }
  /** Works the request out as if it were being saved, so one that could never go through is refused now, not later. */
  private async describe(c: Ctx, d: ApprovalDto): Promise<Asked | null> {
    if (d.kind === 'PURCHASE_ORDER') {
      if (!d.order) throw new BadRequestException('The order is missing');
      if (!c.can.includes('orders')) throw new ForbiddenException('Your role in this shop does not allow this');
      const { reason, totalPaise, partyName } = await this.orders.checkPurchaseOrder(c, d.order);
      return reason ? { title: `Order ${rupees(totalPaise)} from ${partyName}`, reason, amountPaise: totalPaise, payload: d.order } : null;
    }
    if (d.kind === 'BILL') {
      if (!d.bill) throw new BadRequestException('The bill is missing');
      const { reason, totalPaise, partyName } = await this.bills.check(c, d.bill);
      return reason ? { title: `${BILL_LABEL[d.bill.type]} ${rupees(totalPaise)}, ${partyName}`, reason, amountPaise: totalPaise, payload: d.bill } : null;
    }
    if (!d.billId) throw new BadRequestException('Choose the bill');
    const old = await this.bills.bill(c, d.billId);
    if (old.cancelledAt) throw new BadRequestException('This bill is already cancelled');
    if (await this.db.one(`SELECT 1 AS ok FROM khata.approvals WHERE business_id=$1 AND bill_id=$2 AND kind=$3 AND status='WAITING'`, [c.bid, d.billId, d.kind])) throw new ConflictException('This is already waiting for approval');
    if (d.kind === 'BILL_CANCEL') {
      return c.can.includes('bills') ? null : { title: `Cancel ${old.number}, ${rupees(old.totalPaise)}, ${old.partyName}`, reason: 'Cancelling a bill needs approval.', amountPaise: old.totalPaise, payload: {}, billId: d.billId };
    }
    if (!d.bill) throw new BadRequestException('The bill is missing');
    const { reason, totalPaise } = await this.bills.check(c, d.bill, d.billId);
    return reason ? { title: `Change ${old.number} from ${rupees(old.totalPaise)} to ${rupees(totalPaise)}, ${old.partyName}`, reason, amountPaise: totalPaise, payload: d.bill, billId: d.billId } : null;
  }

  async approve(c: Ctx, id: string, note?: string | null) {
    try {
      await this.db.tx(async (m) => {
        const a = await this.waiting(c, id, m);
        const by = await this.db.one(`SELECT name FROM khata.members WHERE business_id=$1 AND user_id=$2`, [c.bid, a.askedBy], m);
        if (!by) throw new BadRequestException('The person who asked is no longer in this shop');
        const asker: Ctx = { bid: c.bid, uid: a.askedBy, name: by.name, role: 'STAFF', can: allowed('OWNER') };
        const done = await this.carryOut(asker, a, m);
        await this.decide(c, a, 'APPROVED', note, m, done);
      });
    } catch (e) {
      if (isUnique(e)) throw new ConflictException('This was already saved another way. Reject the request.');
      throw e;
    }
    return this.list(c);
  }
  private async carryOut(asker: Ctx, a: Row, m: EntityManager): Promise<{ billId?: string; purchaseOrderId?: string }> {
    if (a.kind === 'PURCHASE_ORDER') return { purchaseOrderId: await this.orders.writePurchaseOrder(asker, a.payload as PurchaseOrderDto, m) };
    if (a.kind === 'BILL') return { billId: await this.bills.writeBill(asker, a.payload as BillDto, m) };
    if (a.kind === 'BILL_EDIT') await this.bills.changeBill(asker, a.billId, a.payload as BillDto, m);
    else await this.bills.undoBill(asker, a.billId, m);
    return { billId: a.billId };
  }
  async reject(c: Ctx, id: string, note?: string | null) {
    await this.db.tx(async (m) => this.decide(c, await this.waiting(c, id, m), 'REJECTED', note, m));
    return this.list(c);
  }
  async withdraw(c: Ctx, id: string) {
    const [a] = await this.db.q(`UPDATE khata.approvals SET status='WITHDRAWN', decided_at=now() WHERE business_id=$1 AND id=$2 AND asked_by=$3 AND status='WAITING' RETURNING title`, [c.bid, id, c.uid]);
    if (!a) throw new NotFoundException('This request is no longer waiting');
    await this.core.log(c, 'approval.withdraw', `Took back a request: ${a.title}`);
    return this.list(c);
  }
  private async waiting(c: Ctx, id: string, m: EntityManager) {
    const a = await this.db.one(`SELECT * FROM khata.approvals WHERE business_id=$1 AND id=$2 FOR UPDATE`, [c.bid, id], m);
    if (!a) throw new NotFoundException('Request not found');
    if (a.status !== 'WAITING') throw new ConflictException('Someone has already answered this');
    return a;
  }
  private async decide(c: Ctx, a: Row, status: 'APPROVED' | 'REJECTED', note: string | null | undefined, m: EntityManager, done: { billId?: string; purchaseOrderId?: string } = {}) {
    await this.db.q(`UPDATE khata.approvals SET status=$2, decided_by=$3, decided_at=now(), answer=$4, bill_id=COALESCE($5, bill_id), purchase_order_id=$6 WHERE id=$1`, [a.id, status, c.uid, note ?? null, done.billId ?? null, done.purchaseOrderId ?? null], m);
    await this.queue.notify(c.bid, { kind: 'APPROVAL', userId: a.askedBy, title: `${status === 'APPROVED' ? 'Approved' : 'Not approved'}: ${a.title}`, body: note ?? undefined, link: done.billId ? `/app/bills/view?id=${done.billId}` : done.purchaseOrderId ? `/app/orders?id=${done.purchaseOrderId}` : '/app/approvals' }, m);
    await this.core.log(c, 'approval.answer', `${status === 'APPROVED' ? 'Approved' : 'Rejected'}: ${a.title}`, m);
  }
}
