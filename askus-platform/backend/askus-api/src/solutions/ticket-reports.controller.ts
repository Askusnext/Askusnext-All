import { BadRequestException, Controller, Get, HttpCode, ParseUUIDPipe, Post, Query, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { AccessGuard, AuthUser, CurrentUser, JwtAuthGuard, Permissions, Roles } from '../common/access';
import { Role } from '../common/roles';
import { DashboardService } from './dashboard.service';
import { PARTNER_EARNINGS, partnerEarningsPdf } from './partner-earnings';
import { lastMonths, periodOf } from './period';
import { TicketReportsService } from './ticket-reports.service';

const int = (v: string | undefined, fallback: number) => parseInt(v ?? '', 10) || fallback;

/** A month (YYYY-MM) or two dates (YYYY-MM-DD_YYYY-MM-DD), checked: it also goes into the file's name. */
function needMonth(month?: string): string {
  if (!month) throw new BadRequestException('Choose a month.');
  return periodOf(month).key;
}

function sendExcel(res: Response, name: string, buffer: Buffer) {
  res.set({
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="${name}"`,
    'Content-Length': String(buffer.length),
    'Cache-Control': 'private, no-store',
  });
  res.end(buffer);
}

/** Counters and charts are computed from the tickets the caller is allowed to see, never org-wide for everyone. */
@ApiTags('solutions-ticket-reports')
@ApiBearerAuth()
@Controller()
@UseGuards(JwtAuthGuard, AccessGuard)
@Roles(Role.Employee, Role.Agent)
export class TicketReportsController {
  constructor(private readonly reports: TicketReportsService, private readonly dashboard: DashboardService) {}

  /** Per-category queue / open / expiring ≤ 30 days / expired. */
  @Permissions('reports')
  @Get('dashboard/counters')
  async counters(@CurrentUser() user: AuthUser, @Query('userId', new ParseUUIDPipe({ optional: true })) userId?: string) {
    return this.reports.counters(user, await this.dashboard.owner(user, userId));
  }

  /** Monthly volume, category breakdown and average time to resolve. Admins only. */
  @Roles(Role.Admin)
  @Permissions('reports')
  @Get('analytics/ticket-volume')
  volume(@CurrentUser() user: AuthUser, @Query('month') month?: string, @Query('months') months?: string) {
    return this.reports.ticketVolume(user, month ? periodOf(month) : lastMonths(int(months, 6)));
  }

  /** One month's work items as an Excel file. An Admin gets all of them; an Employee only those they created or are assigned. Never an Askus Partner: it carries our commission. */
  @Roles(Role.Employee)
  @Permissions('tickets')
  @Get('reports/work-items.xlsx')
  async workItems(@CurrentUser() user: AuthUser, @Res() res: Response, @Query('month') month?: string) {
    sendExcel(res, `work-items-${needMonth(month)}.xlsx`, await this.reports.monthlyWorkbook(user, needMonth(month)));
  }

  /** What was done in a month, person by person, as an Excel file. An Admin gets everyone; anyone else only their own work. */
  @Get('reports/staff-work.xlsx')
  async staffWork(@CurrentUser() user: AuthUser, @Res() res: Response, @Query('month') month?: string) {
    sendExcel(res, `work-report-${needMonth(month)}.xlsx`, await this.reports.staffWorkbook(user, needMonth(month)));
  }

  /** What a partner can earn for a referral, by vehicle: for partners and for staff to share. */
  @Get('partner-earnings')
  partnerEarnings() {
    return PARTNER_EARNINGS;
  }

  @Get('partner-earnings.pdf')
  async partnerEarningsFile(@Res() res: Response) {
    const pdf = await partnerEarningsPdf();
    res.set({ 'Content-Type': 'application/pdf', 'Content-Disposition': 'attachment; filename="askus-partner-earning-slab.pdf"', 'Content-Length': String(pdf.length), 'Cache-Control': 'private, no-store' });
    res.end(pdf);
  }

  /** Policies expiring within `days` (default 30) and those already expired. */
  @Permissions('tickets')
  @Get('renewals/upcoming')
  upcoming(@CurrentUser() user: AuthUser, @Query('days') days?: string) {
    return this.reports.upcomingRenewals(user, int(days, 30));
  }

  /** Run the renewal pass now (it also runs by itself every 6 hours). Admins only. */
  @Roles(Role.Admin)
  @Post('renewals/generate')
  @HttpCode(200)
  generate() {
    return this.reports.generateRenewals();
  }
}
