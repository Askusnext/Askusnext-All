import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { plainVehicleNo } from './insurance-duplicates';
import { todayIst } from './renewal-calendar';
import { Ticket } from './solutions.entities';

/** Support work on a policy we arranged: it always belongs to that vehicle's insurance work item. */
export const POLICY_REQUESTS = ['Endorsement', 'Claim'];

/** active: in force today. pending: no policy issued on that work item yet. */
export type PolicyState = 'active' | 'upcoming' | 'expired' | 'pending';
const ORDER: PolicyState[] = ['active', 'upcoming', 'expired', 'pending'];

export interface PolicySummary {
  ticketId: string; ticketNumber: string; status: string;
  vehicleRegNo: string; vehicleName: string; customerName: string;
  insurer: string | null; policyNumber: string | null; startDate: string | null; expiryDate: string | null;
  state: PolicyState;
}

export function policySummary(t: Ticket, today = todayIst()): PolicySummary {
  const np = t.newPolicy;
  // Items finished before the New Policy Details existed kept only the new term, on the policy itself.
  const issued = np?.policyNumber || np?.expiryDate ? np : ['Resolved', 'Closed'].includes(t.status) && t.policy?.expiryDate ? { startDate: t.policy.startDate, expiryDate: t.policy.expiryDate } : null;
  const start = issued?.startDate?.slice(0, 10) || null;
  const expiry = issued?.expiryDate?.slice(0, 10) || null;
  const state: PolicyState = !issued ? 'pending' : expiry && expiry < today ? 'expired' : start && start > today ? 'upcoming' : 'active';
  return {
    ticketId: t.id, ticketNumber: t.ticketNumber, status: t.status,
    vehicleRegNo: t.vehicleRegNo ?? '', vehicleName: t.vehicleName ?? '', customerName: t.customerName,
    insurer: (issued === np && np?.insurer) || null, policyNumber: (issued === np && np?.policyNumber) || null,
    startDate: start, expiryDate: expiry, state,
  };
}

/** The policy in force comes first, then the one starting next, then the one that ended last; unissued ones are last. */
export const byRelevance = (a: PolicySummary, b: PolicySummary) =>
  ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || (b.expiryDate ?? '').localeCompare(a.expiryDate ?? '');

const plain = (v: unknown) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/** Every insurance work item of a vehicle, closed ones included (that is where an issued policy normally is), best match first. */
export async function policiesOfVehicle(m: EntityManager, regNo: unknown): Promise<Ticket[]> {
  const reg = plain(regNo);
  if (!reg) return [];
  const rows = await m.getRepository(Ticket).createQueryBuilder('t')
    .where(`t.ticketType = 'Insurance' AND t.isDraft = false`)
    .andWhere(`${plainVehicleNo('t.vehicle_reg_no')} = :reg`, { reg })
    .orderBy('t.createdAt', 'DESC').take(20).getMany();
  return rows.map((t) => ({ t, s: policySummary(t) })).sort((a, b) => byRelevance(a.s, b.s)).map((x) => x.t);
}

/**
 * What a support work item takes from the insurance work item it is about. The vehicle number is enough: the policy in
 * force is found here, so the link is made even when the screen did not choose one.
 */
export async function resolvePolicyLink(m: EntityManager, input: { regNo?: unknown; linkedTicketId?: unknown; category?: unknown }, current?: Ticket) {
  const regNo = String(input.regNo ?? '').trim().toUpperCase();
  const must = POLICY_REQUESTS.includes(String(input.category ?? ''));
  const what = String(input.category ?? '').toLowerCase();
  if (must && !plain(regNo)) throw new BadRequestException(`Enter the vehicle number this ${what} is for.`);

  const options = await policiesOfVehicle(m, regNo);
  let policy: Ticket | undefined;
  if (input.linkedTicketId) {
    policy = options.find((t) => t.id === input.linkedTicketId);
    if (!policy) throw new BadRequestException('The insurance work item chosen is not for this vehicle. Choose it again.');
  } else policy = options.find((t) => t.id === current?.linkedTicketId) ?? options[0];
  if (must && !policy) throw new BadRequestException(`No insurance work item found for ${regNo}. Check the vehicle number, or create its insurance work item first.`);

  const out: Partial<Ticket> = { linkedTicketId: policy?.id ?? null, vehicleRegNo: policy?.vehicleRegNo ?? (regNo || null) };
  // A ticket the customer raised keeps the customer it came from.
  if ((policy || current?.linkedTicketId) && !current?.raisedByCustomer) {
    Object.assign(out, { vehicleName: policy?.vehicleName ?? null, customerName: policy?.customerName ?? '', customerMobile: policy?.customerMobile ?? '' });
  }
  return out;
}

/** The endorsements, claims and support work on this vehicle's policies, this year's and earlier ones, newest first. */
export function requestsOfPolicy(m: EntityManager, t: Ticket): Promise<Ticket[]> {
  return m.getRepository(Ticket).createQueryBuilder('r')
    .innerJoin(Ticket, 'p', 'p.id = r.linked_ticket_id')
    .where('r.isDraft = false')
    .andWhere(`(p.id = :id OR (:reg <> '' AND ${plainVehicleNo('p.vehicle_reg_no')} = :reg))`, { id: t.id, reg: plain(t.vehicleRegNo) })
    .orderBy('r.createdAt', 'DESC').take(100).getMany();
}
