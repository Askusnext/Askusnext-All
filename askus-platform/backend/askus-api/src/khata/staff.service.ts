import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Db, Row } from './common/db';
import { addDays, rupees, todayIST } from './common/util';
import { Ctx } from './access';
import { CoreService, isUnique } from './core.service';
import { AttendanceDto, EmployeeDto, EmployeePatch, StaffPayDto } from './dto';

/**
 * Salary earned between two days. Monthly staff earn their salary for the month in equal daily
 * shares, minus a full share for each absent day and half for each half day. Daily staff earn only for marked days.
 */
export function earned(e: { salaryType: string; salaryPaise: number; joinedOn: string }, marks: Map<string, string>, from: string, to: string) {
  let total = 0;
  for (let day = from < e.joinedOn ? e.joinedOn : from; day <= to; day = addDays(day, 1)) {
    const s = marks.get(day);
    if (e.salaryType === 'DAILY') total += s === 'PRESENT' || s === 'LEAVE' ? e.salaryPaise : s === 'HALF' ? e.salaryPaise / 2 : 0;
    else {
      const [y, m] = day.split('-').map(Number);
      const share = e.salaryPaise / new Date(Date.UTC(y, m, 0)).getUTCDate();
      total += s === 'ABSENT' ? 0 : s === 'HALF' ? share / 2 : share;
    }
  }
  return Math.round(total);
}

@Injectable()
export class StaffService {
  constructor(private readonly db: Db, private readonly core: CoreService) {}

  /** Everyone with today's mark, this month's counts and what is still owed to them. */
  async list(c: Ctx, day = todayIST(), id?: string): Promise<Row[]> {
    const today = todayIST();
    const [emps, marks, pays] = await Promise.all([
      this.db.q(`SELECT * FROM khata.employees WHERE business_id=$1 AND archived_at IS NULL AND ($2::uuid IS NULL OR id=$2) ORDER BY lower(name)`, [c.bid, id ?? null]),
      this.db.q(`SELECT employee_id, day_date, status FROM khata.attendance WHERE business_id=$1 AND ($2::uuid IS NULL OR employee_id=$2)`, [c.bid, id ?? null]),
      this.db.q(`SELECT employee_id, sum(CASE kind WHEN 'BONUS' THEN -amount_paise ELSE amount_paise END)::bigint AS net_paise FROM khata.employee_payments WHERE business_id=$1 AND voided_at IS NULL GROUP BY employee_id`, [c.bid]),
    ]);
    const net = new Map(pays.map((p) => [p.employeeId, p.netPaise as number]));
    const byEmp = new Map<string, Map<string, string>>();
    for (const m of marks) (byEmp.get(m.employeeId) ?? byEmp.set(m.employeeId, new Map()).get(m.employeeId)!).set(m.dayDate, m.status);
    const month = day.slice(0, 7);
    return emps.map((e) => {
      const mine = byEmp.get(e.id) ?? new Map<string, string>();
      const count = (s: string) => [...mine].filter(([d, v]) => v === s && d.startsWith(month)).length;
      return {
        ...e, status: mine.get(day) ?? null,
        month: { present: count('PRESENT'), absent: count('ABSENT'), half: count('HALF'), leave: count('LEAVE') },
        earnedMonthPaise: earned(e as never, mine, `${today.slice(0, 7)}-01`, today),
        duePaise: earned(e as never, mine, e.joinedOn, today) - (net.get(e.id) ?? 0),
      };
    });
  }
  async get(c: Ctx, id: string, month = todayIST().slice(0, 7)): Promise<Row> {
    const [e] = await this.list(c, `${month}-01`, id);
    if (!e) throw new NotFoundException('Staff member not found');
    const [marks, payments] = await Promise.all([
      this.db.q(`SELECT day_date, status FROM khata.attendance WHERE employee_id=$1 AND to_char(day_date,'YYYY-MM')=$2 ORDER BY day_date`, [id, month]),
      this.db.q(`SELECT id, kind, amount_paise, mode, pay_date, note, created_at FROM khata.employee_payments WHERE employee_id=$1 AND voided_at IS NULL ORDER BY pay_date DESC, created_at DESC LIMIT 200`, [id]),
    ]);
    return { ...e, marks, payments };
  }
  /** One month for one person: what they earned, what was paid, and what is carried over. */
  async slip(c: Ctx, id: string, month: string): Promise<Row> {
    const today = todayIST();
    const from = `${month}-01`;
    if (from > today) throw new BadRequestException('That month has not started');
    const e = await this.db.one(`SELECT * FROM khata.employees WHERE business_id=$1 AND id=$2`, [c.bid, id]);
    if (!e) throw new NotFoundException('Staff member not found');
    const end = addDays(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 1)).toISOString().slice(0, 10), -1);
    const to = end < today ? end : today;
    if (to < e.joinedOn) throw new BadRequestException(`${e.name} joined after that month`);
    const [marks, pays, shop] = await Promise.all([
      this.db.q(`SELECT day_date, status FROM khata.attendance WHERE business_id=$1 AND employee_id=$2 AND day_date<=$3`, [c.bid, id, to]),
      this.db.q(`SELECT kind, amount_paise, mode, pay_date, note FROM khata.employee_payments WHERE business_id=$1 AND employee_id=$2 AND voided_at IS NULL AND pay_date<=$3 ORDER BY pay_date, created_at`, [c.bid, id, to]),
      this.db.one(`SELECT name, address, phone FROM khata.businesses WHERE id=$1`, [c.bid]),
    ]);
    const map = new Map(marks.map((x) => [x.dayDate as string, x.status as string]));
    const sum = (kind: string, inMonth: boolean) => pays.filter((p) => p.kind === kind && (p.payDate >= from) === inMonth).reduce((s, p) => s + p.amountPaise, 0);
    const count = (s: string) => marks.filter((x) => x.status === s && x.dayDate >= from).length;
    const earnedPaise = earned(e as never, map, from, to);
    const broughtPaise = (from > e.joinedOn ? earned(e as never, map, e.joinedOn, addDays(from, -1)) : 0) + sum('BONUS', false) - sum('SALARY', false) - sum('ADVANCE', false) - sum('DEDUCTION', false);
    const [bonusPaise, deductionPaise, paidPaise] = [sum('BONUS', true), sum('DEDUCTION', true), sum('SALARY', true) + sum('ADVANCE', true)];
    return { shop, name: e.name, mobile: e.mobile, salaryType: e.salaryType, salaryPaise: e.salaryPaise, from, to, days: { present: count('PRESENT'), half: count('HALF'), absent: count('ABSENT'), leave: count('LEAVE') },
      broughtPaise, earnedPaise, bonusPaise, deductionPaise, paidPaise, duePaise: broughtPaise + earnedPaise + bonusPaise - deductionPaise - paidPaise, payments: pays.filter((p) => p.payDate >= from) };
  }
  async create(c: Ctx, d: EmployeeDto) {
    const e = await this.db.insert('khata.employees', { ...d, businessId: c.bid });
    await this.core.log(c, 'staff.create', `Added staff ${d.name}`);
    return this.get(c, e.id);
  }
  async patch(c: Ctx, id: string, d: EmployeePatch) {
    const e = await this.db.update('khata.employees', c.bid, id, d);
    if (!e) throw new NotFoundException('Staff member not found');
    await this.core.log(c, 'staff.update', `Updated staff ${e.name}`);
    return this.get(c, id);
  }
  async archive(c: Ctx, id: string) {
    const e = await this.db.one(`UPDATE khata.employees SET archived_at=now() WHERE business_id=$1 AND id=$2 AND archived_at IS NULL RETURNING name`, [c.bid, id]);
    if (!e) throw new NotFoundException('Staff member not found');
    await this.core.log(c, 'staff.archive', `Removed staff ${e.name}`);
  }
  async mark(c: Ctx, d: AttendanceDto) {
    await this.db.tx(async (m) => {
      const ids = [...new Set(d.marks.map((x) => x.employeeId))];
      const known = await this.db.q(`SELECT id FROM khata.employees WHERE business_id=$1 AND id=ANY($2)`, [c.bid, ids], m);
      if (known.length !== ids.length) throw new NotFoundException('Staff member not found');
      for (const x of d.marks) {
        if (!x.status) await this.db.q(`DELETE FROM khata.attendance WHERE business_id=$1 AND employee_id=$2 AND day_date=$3`, [c.bid, x.employeeId, d.dayDate], m);
        else await this.db.insert('khata.attendance', { businessId: c.bid, employeeId: x.employeeId, dayDate: d.dayDate, status: x.status, markedBy: c.uid }, m,
          `ON CONFLICT (employee_id, day_date) DO UPDATE SET status=EXCLUDED.status, marked_by=EXCLUDED.marked_by, updated_at=now()`);
      }
    });
    return this.list(c, d.dayDate);
  }
  async pay(c: Ctx, id: string, d: StaffPayDto) {
    const e = await this.get(c, id);
    const moves = d.kind === 'SALARY' || d.kind === 'ADVANCE';
    const mode = moves ? d.mode ?? 'CASH' : null;
    try {
      await this.db.tx(async (m) => {
        const p = await this.db.insert('khata.employee_payments', { ...d, mode, businessId: c.bid, employeeId: id, createdBy: c.uid }, m);
        if (moves) await this.db.insert('khata.cash_entries', { businessId: c.bid, direction: 'OUT', mode, amountPaise: d.amountPaise, entryDate: d.payDate, category: 'Salary', note: e.name, source: 'STAFF', employeePaymentId: p.id, createdBy: c.uid }, m);
        await this.core.log(c, 'staff.pay', `${d.kind[0]}${d.kind.slice(1).toLowerCase()} ${rupees(d.amountPaise)}: ${e.name}`, m);
      });
    } catch (err) {
      if (!(d.clientId && isUnique(err))) throw err;
    }
    return this.get(c, id);
  }
  async voidPay(c: Ctx, payId: string) {
    await this.db.tx(async (m) => {
      const p = await this.db.one(`UPDATE khata.employee_payments SET voided_at=now() WHERE business_id=$1 AND id=$2 AND voided_at IS NULL RETURNING amount_paise`, [c.bid, payId], m);
      if (!p) throw new NotFoundException('Payment not found');
      await this.db.q(`UPDATE khata.cash_entries SET voided_at=now(), voided_by=$2 WHERE employee_payment_id=$1`, [payId, c.uid], m);
      await this.core.log(c, 'staff.pay.delete', `Deleted staff payment ${rupees(p.amountPaise)}`, m);
    });
  }
}
