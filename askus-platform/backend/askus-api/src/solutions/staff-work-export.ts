import ExcelJS from 'exceljs';
import { And, EntityManager, In, LessThan, MoreThanOrEqual, Not, Like } from 'typeorm';
import { ActivityLog } from '../activity/activity.entities';
import { roleLabel } from '../activity/activity.service';
import { User } from '../identity/identity.entities';
import { periodOf } from './period';
import { Ticket } from './solutions.entities';
import { TicketHistory } from './ticketing.entities';
import { dayIst, excelDay, sheet, STATUS_LABEL, TYPE_LABEL } from './work-items-export';

const AREA: Record<string, string> = {
  tickets: 'Work items', loans: 'Loans', insurance: 'Insurance requests', leads: 'Leads', timesheet: 'Timesheet', attendance: 'Attendance', calendar: 'Calendar',
  tracking: 'Work tracking', auth: 'Login', documents: 'Documents', petty_cash: 'Petty cash', business: 'Business', system: 'System',
};
const area = (m: string) => AREA[m] ?? m;
/** A moment as India time: Excel dates carry no time zone. */
const excelTime = (d: Date) => new Date(d.getTime() + 5.5 * 3_600_000);

export interface WorkPerson { id: string; name: string; role: string }
type Log = Pick<ActivityLog, 'actorId' | 'createdAt' | 'module' | 'action' | 'entityType' | 'entityId' | 'entityLabel' | 'summary'>;
type History = Pick<TicketHistory, 'ticketId' | 'changedById' | 'fieldChanged' | 'oldValue' | 'newValue'>;
type Item = Pick<Ticket, 'id' | 'ticketNumber' | 'ticketType' | 'title' | 'status' | 'customerName' | 'vehicleRegNo' | 'createdById' | 'createdAt'>;
export interface WorkRecords { people: WorkPerson[]; logs: Log[]; history: History[]; items: Item[] }

/** A month or other period of work (see periodOf), person by person: totals, each day, the work items they handled, and every action. */
export async function staffWorkXlsx(asked: string, { people, logs, history, items }: WorkRecords): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'AskUs Solutions';
  const { start: first, end: after } = periodOf(asked);
  const inPeriod = (d: Date) => d >= first && d < after;
  const itemOf = new Map(items.map((t) => [t.id, t]));
  const collected = (h: History[]) => h.filter((x) => x.fieldChanged === 'collected amount').reduce((s, x) => s + Number(x.newValue ?? 0) - Number(x.oldValue ?? 0), 0);
  const group = <T>(rows: T[], key: (r: T) => string | null) => {
    const out = new Map<string, T[]>();
    for (const r of rows) {
      const k = key(r);
      if (!k) continue;
      const list = out.get(k);
      if (list) list.push(r); else out.set(k, [r]);
    }
    return out;
  };
  const logsOf = group(logs, (l) => l.actorId);
  const historyOf = group(history, (h) => h.changedById);
  // Signing in is shown among the actions, but is not work.
  const worked = (rows: Log[]) => rows.filter((l) => l.module !== 'auth');

  const everyone = people.map((p) => {
    const all = logsOf.get(p.id) ?? [];
    const mine = historyOf.get(p.id) ?? [];
    const created = items.filter((t) => t.createdById === p.id && inPeriod(t.createdAt)).map((t) => t.id);
    const closed = new Set(mine.filter((h) => h.fieldChanged === 'status' && h.newValue === 'Closed').map((h) => h.ticketId));
    const touched = new Set([...created, ...mine.map((h) => h.ticketId), ...worked(all).filter((l) => l.entityType === 'ticket' && l.entityId).map((l) => l.entityId!)]);
    return { p, all, work: worked(all), mine, created: new Set(created), closed, touched };
  });

  const areas = [...new Set(worked(logs).map((l) => l.module))].filter((m) => m !== 'tickets').sort();
  sheet(wb, 'Summary', [
    { head: 'Name', width: 26, value: (r) => r.p.name },
    { head: 'Role', value: (r) => r.p.role },
    { head: 'Days worked', kind: 'count', value: (r) => new Set(r.work.map((l) => dayIst(l.createdAt))).size },
    { head: 'Work items created', kind: 'count', value: (r) => r.created.size },
    { head: 'Work items handled', kind: 'count', value: (r) => r.touched.size },
    { head: 'Work items closed', kind: 'count', value: (r) => r.closed.size },
    { head: 'Amount collected', kind: 'money', value: (r) => collected(r.mine) },
    { head: 'Actions on work items', kind: 'count', value: (r) => r.work.filter((l) => l.module === 'tickets').length },
    ...areas.map((m) => ({ head: `Actions: ${area(m)}`, kind: 'count' as const, value: (r: (typeof everyone)[number]) => r.work.filter((l) => l.module === m).length })),
    { head: 'All actions', kind: 'count', value: (r) => r.work.length },
    { head: 'First active', kind: 'time', value: (r) => (r.all.length ? excelTime(r.all[0].createdAt) : null) },
    { head: 'Last active', kind: 'time', value: (r) => (r.all.length ? excelTime(r.all[r.all.length - 1].createdAt) : null) },
  ], everyone);

  const days = everyone.flatMap(({ p, all }) => [...group(all, (l) => dayIst(l.createdAt))].map(([day, rows]) => ({ p, day, rows, work: worked(rows) })));
  sheet(wb, 'Day by day', [
    { head: 'Name', width: 26, value: (r) => r.p.name },
    { head: 'Date', kind: 'date', value: (r) => excelDay(r.day) },
    { head: 'First active', kind: 'time', value: (r) => excelTime(r.rows[0].createdAt) },
    { head: 'Last active', kind: 'time', value: (r) => excelTime(r.rows[r.rows.length - 1].createdAt) },
    { head: 'Actions', kind: 'count', value: (r) => r.work.length },
    { head: 'What on', width: 60, value: (r) => [...group(r.work, (l) => l.module)].map(([m, l]) => `${area(m)}: ${l.length}`).join(', ') },
  ], days);

  const handled = everyone.flatMap(({ p, work, mine, created, closed, touched }) => [...touched].map((id) => ({
    p, t: itemOf.get(id), label: work.find((l) => l.entityId === id)?.entityLabel, created: created.has(id), closed: closed.has(id),
    collected: collected(mine.filter((h) => h.ticketId === id)), actions: work.filter((l) => l.entityId === id).length,
  })));
  sheet(wb, 'Work items', [
    { head: 'Name', width: 26, value: (r) => r.p.name },
    { head: 'Work item', width: 14, value: (r) => r.t?.ticketNumber ?? r.label },
    { head: 'Type', value: (r) => (r.t ? TYPE_LABEL[r.t.ticketType] ?? r.t.ticketType : 'Deleted') },
    { head: 'Title', width: 34, value: (r) => r.t?.title },
    { head: 'Customer', width: 26, value: (r) => r.t?.customerName },
    { head: 'Vehicle number', value: (r) => r.t?.vehicleRegNo },
    { head: 'Status now', value: (r) => (r.t ? STATUS_LABEL[r.t.status] ?? r.t.status : null) },
    { head: 'Created it', width: 12, value: (r) => (r.created ? 'Yes' : null) },
    { head: 'Closed it', width: 12, value: (r) => (r.closed ? 'Yes' : null) },
    { head: 'Amount collected', kind: 'money', value: (r) => r.collected || null },
    { head: 'Actions', kind: 'count', value: (r) => r.actions },
  ], handled);

  const names = new Map(people.map((p) => [p.id, p]));
  sheet(wb, 'All actions', [
    { head: 'Name', width: 26, value: (l) => names.get(l.actorId!)?.name },
    { head: 'Date and time', kind: 'time', value: (l) => excelTime(l.createdAt) },
    { head: 'Area', value: (l) => area(l.module) },
    { head: 'Item', width: 16, value: (l) => l.entityLabel },
    { head: 'What was done', width: 100, value: (l) => l.summary },
  ], logs.filter((l) => l.actorId && names.has(l.actorId)));

  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Everything recorded in a month or other period: for one person, or for all staff and partners (also those who did nothing). */
export async function staffWorkRecords(m: EntityManager, asked: string, onlyId?: string): Promise<WorkRecords> {
  const { start, end } = periodOf(asked);
  const when = And(MoreThanOrEqual(start), LessThan(end));
  const logs = await m.getRepository(ActivityLog).find({
    // Only opening a record is not work, and there are very many of them.
    where: { createdAt: when, action: Not(Like('%viewed')), ...(onlyId ? { actorId: onlyId } : { actorRole: Not(In(['Customer', 'System'])) }) },
    select: { id: true, actorId: true, createdAt: true, module: true, action: true, entityType: true, entityId: true, entityLabel: true, summary: true },
    order: { createdAt: 'ASC' },
  });
  const history = await m.getRepository(TicketHistory).find({ where: { changedAt: when, fieldChanged: In(['status', 'collected amount']), ...(onlyId ? { changedById: onlyId } : {}) } });

  const users = m.getRepository(User).createQueryBuilder('u');
  const active = [...new Set(logs.map((l) => l.actorId).filter((id): id is string => !!id))];
  if (onlyId) users.where('u.id = :onlyId', { onlyId });
  else {
    users.where(`(u.isActive = true AND u.roles ~ '(^|,)(SUPER_ADMIN|ADMIN|EMPLOYEE|AGENT)(,|$)')`);
    if (active.length) users.orWhere('u.id IN (:...active)', { active });
  }
  const people = (await users.orderBy('u.fullName', 'ASC', 'NULLS LAST').getMany())
    .map((u) => { const role = roleLabel(u.roles); return { id: u.id, name: u.fullName ?? u.email ?? u.mobile ?? u.id, role: role === 'Agent' ? 'Askus Partner' : role }; });

  const ids = [...new Set([...history.map((h) => h.ticketId), ...logs.filter((l) => l.entityType === 'ticket').map((l) => l.entityId)])].filter((id): id is string => /^[0-9a-f-]{36}$/i.test(id ?? ''));
  const items = await m.getRepository(Ticket).createQueryBuilder('t')
    .select(['t.id', 't.ticketNumber', 't.ticketType', 't.title', 't.status', 't.customerName', 't.vehicleRegNo', 't.createdById', 't.createdAt'])
    .where('t.isDraft = false')
    .andWhere(`(t.id = ANY(:ids) OR (t.createdAt >= :start AND t.createdAt < :end${onlyId ? ' AND t.createdById = :onlyId' : ''}))`, { ids, start, end, onlyId })
    .getMany();
  return { people, logs, history, items };
}
