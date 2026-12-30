import { CallHandler, CanActivate, ExecutionContext, ForbiddenException, Injectable, NestInterceptor, NotFoundException, SetMetadata, UnauthorizedException, UseGuards, UseInterceptors, applyDecorators, createParamDecorator } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { isUUID } from 'class-validator';
import { Observable } from 'rxjs';
import { Db, shopScope } from './common/db';
import { AuthedRequest, JwtAuthGuard } from './login';

export type ShopRole = 'OWNER' | 'MANAGER' | 'STAFF';

/** What a role can be allowed to do. Everyone in the shop can already add customers, entries, bills and payments. */
export const PERMISSIONS = {
  entries: 'Change and delete khata entries, import and archive contacts',
  bills: 'Change and cancel bills',
  items: 'Add items and change stock',
  orders: 'Purchase orders and online orders',
  money: 'Cashbook, expenses and daily closing',
  reports: 'Home figures, reports and downloads',
  staff: 'Staff, attendance and salaries',
  shop: 'Shop details, team list, activity, coupons and reminder settings',
  approve: 'Approve discounts, returns, purchases and bill changes',
} as const;
export type Permission = keyof typeof PERMISSIONS;
const ALL = Object.keys(PERMISSIONS) as Permission[];
/** Owner and Manager have everything here, Staff none of it. A role made by the owner has exactly what they ticked. */
export const allowed = (role: ShopRole, custom?: string[] | null): Permission[] => (role === 'OWNER' ? ALL : custom ? ALL.filter((p) => custom.includes(p)) : role === 'MANAGER' ? ALL : []);

/** Who is acting, in which shop. Every service method takes this, so no query can forget the shop. */
export interface Ctx {
  bid: string; uid: string; name: string; role: ShopRole; can: Permission[];
  /** Set when no person did it but something acting for them, such as other software. The activity list names it. */
  via?: string;
}

const NEEDS = 'khata:needs';
/** The permission a route needs. Without it any member of the shop may call the route. */
export const Can = (p: Permission | 'owner') => SetMetadata(NEEDS, p);

@Injectable()
export class ShopGuard implements CanActivate {
  constructor(private readonly db: Db, private readonly reflector: Reflector) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AuthedRequest & { shop: Ctx }>();
    const bid = req.params.bid;
    // Checked on every request, so removing someone from the team or signing out a device takes effect at once.
    const m = isUUID(bid)
      ? await this.db.one<{ role: ShopRole; name: string; permissions: string[] | null; ended: boolean }>(
          `SELECT m.role, m.name, r.permissions, NOT EXISTS (SELECT 1 FROM identity.sessions s JOIN identity.users u ON u.id=s.user_id WHERE s.family_id=$3 AND s.user_id=$2 AND s.revoked_at IS NULL AND u.is_active) AS ended
           FROM khata.members m JOIN khata.businesses b ON b.id=m.business_id LEFT JOIN khata.roles r ON r.id=m.role_id
           WHERE m.business_id=$1 AND m.user_id=$2 AND b.deleted_at IS NULL`, [bid, req.user.id, req.user.sid ?? null])
      : undefined;
    if (!m) throw new NotFoundException('Shop not found');
    if (m.ended) throw new UnauthorizedException('You are signed out on this device');
    const can = allowed(m.role, m.permissions);
    const need = this.reflector.getAllAndOverride<Permission | 'owner' | undefined>(NEEDS, [ctx.getHandler(), ctx.getClass()]);
    if (need && (need === 'owner' ? m.role !== 'OWNER' : !can.includes(need))) throw new ForbiddenException('Your role in this shop does not allow this');
    req.shop = { bid, uid: req.user.id, name: m.name, role: m.role, can };
    return true;
  }
}

/** Runs the rest of the request inside the shop, so Row-Level Security applies to its queries. */
@Injectable()
export class ShopScope implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler) {
    const { bid } = ctx.switchToHttp().getRequest<{ shop: Ctx }>().shop;
    return new Observable((out) => shopScope.run(bid, () => next.handle().subscribe(out)));
  }
}

/** This person may not do it alone, but may ask someone who can approve. The website and app look for the code. */
export class ApprovalNeeded extends ForbiddenException {
  constructor(readonly reason: string) { super({ statusCode: 403, code: 'APPROVAL', error: 'Forbidden', message: reason }); }
}

export const ShopRoute = () => applyDecorators(UseGuards(JwtAuthGuard, ShopGuard), UseInterceptors(ShopScope));
export const Shop = createParamDecorator((_: unknown, ctx: ExecutionContext): Ctx => ctx.switchToHttp().getRequest().shop);
