import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, Repository, SelectQueryBuilder } from 'typeorm';
import { AuthUser } from '../common/access';
import { Role } from '../common/roles';
import { Team, TeamMember } from './calendar.entities';
import { referredTo, referrerOf } from './referral-commissions';
import { Ticket, TicketType } from './solutions.entities';

/** Which ticket categories belong to which venture/team. An Admin works the categories of the teams they are in. */
export const TEAM_CATEGORIES: Record<Team, TicketType[]> = {
  'AskUs Taxi': ['O2Taxi'],
  'Alphaa Insurance': ['Insurance', 'NewInsurance', 'Payment'],
  'Alphaa Loans': ['Loans', 'CCBillPayment', 'CCSwipe'],
  'Organic Port': [],
  'Software team': ['Support'],
};

/** Not tied to a single venture, so every Admin handles them. */
export const SHARED_CATEGORIES: TicketType[] = ['General', 'DailyActivity', 'Office', 'Other'];

export const isSuperAdmin = (u: AuthUser) => u.roles.includes(Role.SuperAdmin);
export const isAdminOrSuper = (u: AuthUser) => isSuperAdmin(u) || u.roles.includes(Role.Admin);

export interface TicketScope {
  /** Super Admin: every ticket. */
  all: boolean;
  /** Admin and Super Admin: may look at every ticket, whichever team it belongs to. Changing one still needs canAccess. */
  viewAll: boolean;
  /** Employee: may open any insurance work item to read it (never an Askus Partner). Lists still show only their own. */
  viewInsurance?: boolean;
  /** Askus Partner: also the work items of customers they referred, whoever created them. */
  referred?: boolean;
  userId: string;
  /** Admin: the categories they may work on (their teams' plus the shared ones). Empty for Employee/Agent. */
  categories: TicketType[];
}

/**
 * The one place that decides who may see or change a ticket (so a guessed ticket id gives nothing):
 *  - Employee / Agent: tickets they created or are assigned to. An Agent (Askus Partner) also has those they referred. An Employee may also open any insurance work item to read it,
 *    because the New Work Item form sends them to the one a vehicle already has
 *  - Admin: those, plus every ticket in their teams' categories; every other ticket is view only (list, detail, files)
 *  - Super Admin: everything
 */
@Injectable()
export class TicketAccessService {
  constructor(@InjectRepository(TeamMember) private readonly members: Repository<TeamMember>) {}

  async scopeFor(user: AuthUser): Promise<TicketScope> {
    if (isSuperAdmin(user)) return { all: true, viewAll: true, userId: user.id, categories: [] };
    if (!isAdminOrSuper(user)) return { all: false, viewAll: false, viewInsurance: user.roles.includes(Role.Employee), referred: user.roles.includes(Role.Agent), userId: user.id, categories: [] };
    const teams = (await this.members.find({ where: { userId: user.id } })).map((m) => m.team);
    const cats = new Set<TicketType>(SHARED_CATEGORIES);
    for (const t of teams) for (const c of TEAM_CATEGORIES[t] ?? []) cats.add(c);
    return { all: false, viewAll: true, userId: user.id, categories: [...cats] };
  }

  /** Narrows a ticket query to what this person may work on. `alias` is the ticket alias in the query. */
  restrict<T extends object>(qb: SelectQueryBuilder<T>, alias: string, scope: TicketScope): SelectQueryBuilder<T> {
    if (scope.all) return qb;
    return qb.andWhere(new Brackets((w) => {
      w.where(`${alias}.createdById = :scopeUser`, { scopeUser: scope.userId })
        .orWhere(`${alias}.assignedToId = :scopeUserText`, { scopeUserText: scope.userId });
      if (scope.referred) w.orWhere(`(${alias}.isDraft = false AND ${referredTo(alias, 'scopeUser')})`);
      if (scope.categories.length) w.orWhere(`${alias}.ticketType IN (:...scopeCats)`, { scopeCats: scope.categories });
    }));
  }

  /** Narrows a query to what this person may look at. The list, dashboard, analytics and renewals all use it, so they agree. */
  restrictToView<T extends object>(qb: SelectQueryBuilder<T>, alias: string, scope: TicketScope): SelectQueryBuilder<T> {
    return scope.viewAll ? qb : this.restrict(qb, alias, scope);
  }

  /** One person's own items: the ones they created, are assigned to or (a partner) referred. Used on top of restrictToView(), never instead of it. */
  ownedBy<T extends object>(qb: SelectQueryBuilder<T>, alias: string, userId: string): SelectQueryBuilder<T> {
    return qb.andWhere(new Brackets((w) => {
      w.where(`${alias}.createdById = :ownerId`, { ownerId: userId }).orWhere(`${alias}.assignedToId = :ownerIdText`, { ownerIdText: userId })
        .orWhere(referredTo(alias, 'ownerId'));
    }));
  }

  /** May open it to read. Someone else's draft is not a work item yet, so viewAll does not reach it. */
  canView(t: Pick<Ticket, 'createdById' | 'assignedToId' | 'ticketType' | 'isDraft'> & Partial<Pick<Ticket, 'linkedTicketId' | 'referredById' | 'newPolicy'>>, scope: TicketScope): boolean {
    return this.canAccess(t, scope) || ((scope.viewAll || (!!scope.viewInsurance && t.ticketType === 'Insurance')) && !t.isDraft);
  }

  /** May work on it: change, comment, upload or delete. */
  canAccess(t: Pick<Ticket, 'createdById' | 'assignedToId' | 'ticketType'> & Partial<Pick<Ticket, 'linkedTicketId' | 'isDraft' | 'referredById' | 'newPolicy'>>, scope: TicketScope): boolean {
    return scope.all || t.createdById === scope.userId || t.assignedToId === scope.userId || scope.categories.includes(t.ticketType)
      || (!!scope.referred && !t.isDraft && referrerOf(t)?.id === scope.userId)
      // An endorsement or claim belongs to the team that looks after the insurance too.
      || (!!t.linkedTicketId && scope.categories.includes('Insurance'));
  }
}
