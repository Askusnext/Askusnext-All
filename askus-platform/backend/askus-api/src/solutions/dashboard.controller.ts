import { Controller, Get, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AccessGuard, AuthUser, CurrentUser, JwtAuthGuard, Permissions, Roles } from '../common/access';
import { Role } from '../common/roles';
import { DashboardService } from './dashboard.service';

@ApiTags('solutions-dashboard')
@ApiBearerAuth()
@Controller('dashboard')
@UseGuards(JwtAuthGuard, AccessGuard)
@Roles(Role.Employee, Role.Agent)
@Permissions('reports')
/** A report's `month` is YYYY-MM, or two dates as YYYY-MM-DD_YYYY-MM-DD (see periodOf). */
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  /** Who an Admin may choose on the dashboard. */
  @Roles(Role.Admin)
  @Get('users')
  users(@CurrentUser() user: AuthUser) {
    return this.dashboard.people(user);
  }

  /** What each employee and partner did in a month or other period: an Admin's team, or everyone for a Super Admin. */
  @Roles(Role.Admin)
  @Get('staff-performance')
  staffPerformance(@CurrentUser() user: AuthUser, @Query('month') month?: string) {
    return this.dashboard.getStaffPerformance(user, month);
  }

  /** A partner's targets, achievement and earnings for this month. */
  @Get('partner')
  partner(@CurrentUser() user: AuthUser, @Query('userId', new ParseUUIDPipe({ optional: true })) userId?: string) {
    return this.dashboard.getPartnerPerformance(user, userId);
  }

  /** Payments collected and pending, person by person, for one month or other period. */
  @Get('collections')
  collections(@CurrentUser() user: AuthUser, @Query('month') month?: string, @Query('userId', new ParseUUIDPipe({ optional: true })) userId?: string) {
    return this.dashboard.getCollections(user, month, userId);
  }

  /** Referral commissions paid and pending, partner by partner. A partner sees only their own. */
  @Roles(Role.Admin, Role.Agent)
  @Permissions('tickets')
  @Get('referral-commissions')
  referralCommissions(@CurrentUser() user: AuthUser, @Query('month') month?: string) {
    return this.dashboard.getReferralCommissions(user, month);
  }

  @Get('kpis')
  kpis(@CurrentUser() user: AuthUser, @Query('userId', new ParseUUIDPipe({ optional: true })) userId?: string) {
    return this.dashboard.getKPIs(user, userId);
  }

  @Get('expiry-alerts')
  expiryAlerts(@CurrentUser() user: AuthUser, @Query('days') days?: string, @Query('userId', new ParseUUIDPipe({ optional: true })) userId?: string) {
    return this.dashboard.getExpiryAlerts(user, Math.min(365, parseInt(days || '60', 10) || 60), userId);
  }

  @Get('monthly')
  monthly(@CurrentUser() user: AuthUser, @Query('userId', new ParseUUIDPipe({ optional: true })) userId?: string) {
    return this.dashboard.getMonthly(user, userId);
  }
}
