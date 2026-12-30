import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { Db, Row } from './common/db';
import { Queue } from './common/queue';
import { monthDay, niceDay, rupees, todayIST } from './common/util';
import { Ctx } from './access';
import { BillsService } from './bills.service';
import { CoreService, isUnique } from './core.service';
import { PlanChangeDto, PlanPaidDto, PlanPaymentsDto, RepeatDto, RepeatDueDto } from './dto';

/** Money the shop still has to pay: expenses that come back every month, and payments planned for suppliers. */
@Injectable()
export class UpcomingService {
  constructor(private readonly db: Db, private readonly core: CoreService, private readonly bills: BillsService, private readonly queue: Queue) {}

  async list(c: Ctx) {
    const planned = `SELECT x.id, x.party_id, p.name AS party_name, x.bill_id, b.number AS bill_number, x.amount_paise, x.due_on, x.note, x.paid_at FROM khata.planned_payments x JOIN khata.parties p ON p.id=x.party_id LEFT JOIN khata.bills b ON b.id=x.bill_id WHERE x.business_id=$1 AND x.cancelled_at IS NULL`;
    const [repeats, open, paid] = await Promise.all([
      this.db.q(`SELECT id, category, amount_paise, mode, note, month_day, next_on, auto FROM khata.repeats WHERE business_id=$1 AND ended_at IS NULL ORDER BY next_on, lower(category)`, [c.bid]),
      this.db.q(`${planned} AND x.paid_at IS NULL ORDER BY x.due_on, x.created_at, x.position LIMIT 500`, [c.bid]),
      this.db.q(`${planned} AND x.paid_at IS NOT NULL ORDER BY x.paid_at DESC LIMIT 20`, [c.bid]),
    ]);
    return { today: todayIST(), repeats: repeats.map((r) => ({ ...r, monthDay: Number(r.monthDay) })), planned: open, paid };
  }

  // ── Every month ──
  async saveRepeat(c: Ctx, d: RepeatDto, id?: string) {
    const old = id ? await this.db.one(`SELECT next_on, month_day FROM khata.repeats WHERE business_id=$1 AND id=$2 AND ended_at IS NULL`, [c.bid, id]) : undefined;
    if (id && !old) throw new NotFoundException('This expense was removed');
    const same = old?.nextOn === d.nextOn;
    if (!same && d.nextOn < todayIST()) throw new BadRequestException('Choose today or a later day');
    if (!id && (await this.db.one(`SELECT count(*) AS n_count FROM khata.repeats WHERE business_id=$1 AND ended_at IS NULL`, [c.bid]))!.nCount >= 100) throw new BadRequestException('You can have up to 100 expenses that repeat');
    // Rent due on the 31st stays on the last day of each month, even after February.
    const row = { ...d, monthDay: same ? old!.monthDay : Number(d.nextOn.slice(8)) };
    if (id) await this.db.update('khata.repeats', c.bid, id, row);
    else await this.db.insert('khata.repeats', { ...row, businessId: c.bid, createdBy: c.uid });
    await this.core.log(c, 'repeat.save', `${d.category} ${rupees(d.amountPaise)} every month`);
    return this.list(c);
  }
  async endRepeat(c: Ctx, id: string) {
    const r = await this.db.one(`UPDATE khata.repeats SET ended_at=now(), updated_at=now() WHERE business_id=$1 AND id=$2 AND ended_at IS NULL RETURNING category`, [c.bid, id]);
    if (!r) throw new NotFoundException('This expense was removed');
    await this.core.log(c, 'repeat.end', `${r.category} no longer repeats`);
    return this.list(c);
  }
  /** Writes the expense that is due and moves on to next month. The same due date is only ever done once. */
  private async done(bid: string, uid: string, id: string, d: RepeatDueDto, m: EntityManager, add: boolean): Promise<Row | null> {
    const r = await this.db.one(`SELECT * FROM khata.repeats WHERE business_id=$1 AND id=$2 AND ended_at IS NULL FOR UPDATE`, [bid, id], m);
    if (!r) throw new NotFoundException('This expense was removed');
    if (r.nextOn !== d.dueOn) return null;
    const amountPaise = d.amountPaise ?? r.amountPaise;
    if (add) await this.db.insert('khata.cash_entries', { businessId: bid, direction: 'OUT', mode: d.mode ?? r.mode, amountPaise, entryDate: d.entryDate ?? todayIST(), category: r.category, note: r.note, createdBy: uid }, m);
    await this.db.q(`UPDATE khata.repeats SET next_on=$2, updated_at=now() WHERE id=$1`, [id, monthDay(r.nextOn, 1, r.monthDay)], m);
    return { ...r, amountPaise };
  }
  async payRepeat(c: Ctx, id: string, d: RepeatDueDto, add: boolean) {
    await this.db.tx(async (m) => {
      const r = await this.done(c.bid, c.uid, id, d, m, add);
      if (r) await this.core.log(c, add ? 'repeat.add' : 'repeat.skip', add ? `Cashbook out ${rupees(r.amountPaise)}: ${r.category}` : `Skipped ${r.category} of ${niceDay(d.dueOn)}`, m);
    });
    return this.list(c);
  }
  /** Adds the ones that add themselves, each on its own date even if the server was off that day. */
  async addDue(bid: string, day: string) {
    for (const r of await this.db.q(`SELECT id, created_by, month_day, next_on FROM khata.repeats WHERE business_id=$1 AND auto AND ended_at IS NULL AND next_on<=$2 ORDER BY next_on`, [bid, day])) {
      for (let on = r.nextOn as string, n = 0; on <= day && n < 24; on = monthDay(on, 1, r.monthDay), n++) {
        await this.db.tx(async (m) => {
          const x = await this.done(bid, r.createdBy, r.id, { dueOn: on, entryDate: on }, m, true);
          if (x) await this.queue.notify(bid, { kind: 'PAY', permission: 'money', title: `${x.category} ${rupees(x.amountPaise)} added to the cashbook`, body: `It repeats every month. This one is for ${niceDay(on)}.`, link: '/app/upcoming' }, m);
        });
      }
    }
  }

  // ── Planned for suppliers ──
  async plan(c: Ctx, d: PlanPaymentsDto) {
    if (d.parts.some((p) => p.dueOn < todayIST())) throw new BadRequestException('Choose today or a later day');
    const total = d.parts.reduce((s, p) => s + p.amountPaise, 0);
    try {
      await this.db.tx(async (m) => {
        const party = await this.core.party(c, d.partyId, m);
        if (party.type !== 'SUPPLIER' || party.archivedAt) throw new BadRequestException('Choose a supplier');
        if (d.billId) {
          const b = await this.db.one(`SELECT number, type, party_id, cancelled_at, total_paise-paid_paise AS left_paise FROM khata.bills WHERE business_id=$1 AND id=$2 FOR UPDATE`, [c.bid, d.billId], m);
          if (!b || b.type !== 'PURCHASE' || b.partyId !== d.partyId || b.cancelledAt) throw new BadRequestException('Choose a purchase bill of this supplier');
          const before = (await this.db.one(`SELECT COALESCE(sum(amount_paise),0)::bigint AS sum_paise FROM khata.planned_payments WHERE bill_id=$1 AND paid_at IS NULL AND cancelled_at IS NULL AND client_id IS DISTINCT FROM $2`, [d.billId, d.clientId ?? null], m))!.sumPaise;
          if (before + total > b.leftPaise) throw new BadRequestException(before ? `${rupees(b.leftPaise)} is left on ${b.number}, and ${rupees(before)} of it is already planned` : `Only ${rupees(b.leftPaise)} is left on ${b.number}`);
        }
        for (const [position, p] of d.parts.entries()) await this.db.insert('khata.planned_payments', { businessId: c.bid, clientId: d.clientId, position, partyId: d.partyId, billId: d.billId, ...p, note: d.note, createdBy: c.uid }, m);
        await this.core.log(c, 'plan.create', `Planned ${rupees(total)} for ${party.name}${d.parts.length > 1 ? ` in ${d.parts.length} payments` : ` on ${niceDay(d.parts[0].dueOn)}`}`, m);
      });
    } catch (e) {
      if (!(d.clientId && isUnique(e))) throw e;
    }
    return this.list(c);
  }
  async changePlan(c: Ctx, id: string, d: PlanChangeDto) {
    await this.db.tx(async (m) => {
      const x = await this.open(c, id, m);
      if (d.dueOn !== x.dueOn && d.dueOn < todayIST()) throw new BadRequestException('Choose today or a later day');
      if (x.billId && d.amountPaise > x.amountPaise) {
        const r = (await this.db.one(`SELECT b.total_paise-b.paid_paise-(SELECT COALESCE(sum(amount_paise),0) FROM khata.planned_payments WHERE bill_id=b.id AND id<>$2 AND paid_at IS NULL AND cancelled_at IS NULL) AS free_paise FROM khata.bills b WHERE b.id=$1`, [x.billId, id], m))!;
        if (d.amountPaise > r.freePaise) throw new BadRequestException(`Only ${rupees(Math.max(r.freePaise, 0))} of this bill is not planned yet`);
      }
      await this.db.update('khata.planned_payments', c.bid, id, d, m);
      await this.core.log(c, 'plan.change', `Changed a planned payment to ${rupees(d.amountPaise)} on ${niceDay(d.dueOn)}`, m);
    });
    return this.list(c);
  }
  private async open(c: Ctx, id: string, m: EntityManager) {
    const x = await this.db.one(`SELECT * FROM khata.planned_payments WHERE business_id=$1 AND id=$2 AND cancelled_at IS NULL FOR UPDATE`, [c.bid, id], m);
    if (!x) throw new NotFoundException('This planned payment was removed');
    if (x.paidAt) throw new BadRequestException('This payment is already recorded');
    return x;
  }
  /** Records the payment in the khata and the cashbook, and on the bill if the plan was for one. */
  async payPlan(c: Ctx, id: string, d: PlanPaidDto) {
    await this.db.tx(async (m) => {
      const x = await this.open(c, id, m);
      const cashEntryId = x.billId ? await this.bills.payIn(c, x.billId, d, m) : (await this.core.entryIn(c, x.partyId, { ...d, kind: 'GAVE', note: x.note ?? 'Planned payment' }, m)).cashId;
      await this.db.q(`UPDATE khata.planned_payments SET paid_at=now(), cancelled_at=NULL, amount_paise=$2, cash_entry_id=$3, updated_at=now() WHERE id=$1`, [id, d.amountPaise, cashEntryId], m);
    });
    return this.list(c);
  }
  async dropPlan(c: Ctx, id: string) {
    await this.db.tx(async (m) => {
      const x = await this.open(c, id, m);
      await this.db.q(`UPDATE khata.planned_payments SET cancelled_at=now(), updated_at=now() WHERE id=$1`, [id], m);
      await this.core.log(c, 'plan.drop', `Removed a planned payment of ${rupees(x.amountPaise)}`, m);
    });
    return this.list(c);
  }

  /** One message in the morning about what has to be paid that day. */
  async tellToday(bid: string, day: string) {
    const rows = await this.db.q(`SELECT category AS name, amount_paise FROM khata.repeats WHERE business_id=$1 AND NOT auto AND ended_at IS NULL AND next_on=$2
      UNION ALL SELECT p.name, x.amount_paise FROM khata.planned_payments x JOIN khata.parties p ON p.id=x.party_id WHERE x.business_id=$1 AND x.due_on=$2 AND x.paid_at IS NULL AND x.cancelled_at IS NULL ORDER BY 2 DESC`, [bid, day]);
    if (!rows.length) return;
    const total = rows.reduce((s, r) => s + r.amountPaise, 0);
    await this.queue.notify(bid, { kind: 'PAY', permission: 'money', title: `To pay today: ${rupees(total)}`, body: rows.slice(0, 5).map((r) => `${r.name} ${rupees(r.amountPaise)}`).join(', ') + (rows.length > 5 ? ` and ${rows.length - 5} more` : ''), link: '/app/upcoming' });
  }
}
