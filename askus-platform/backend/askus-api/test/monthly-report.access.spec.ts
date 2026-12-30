import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AccessGuard } from '../src/common/access';
import { Role } from '../src/common/roles';
import { TicketReportsController } from '../src/solutions/ticket-reports.controller';

const may = (roles: Role[], permissions: string[]) => new AccessGuard(new Reflector()).canActivate({
  switchToHttp: () => ({ getRequest: () => ({ user: { id: 'me', roles, permissions } }) }),
  getHandler: () => TicketReportsController.prototype.workItems, getClass: () => TicketReportsController,
} as unknown as ExecutionContext);

it('lets staff who use work items download the monthly report, never a partner or a customer', () => {
  expect(may([Role.Employee], ['tickets'])).toBe(true);
  expect(may([Role.Admin], [])).toBe(true);
  expect(may([Role.SuperAdmin], [])).toBe(true);
  expect(() => may([Role.Employee], [])).toThrow(ForbiddenException);
  expect(() => may([Role.Agent], ['tickets', 'reports'])).toThrow(ForbiddenException);
  expect(() => may([Role.Customer], ['tickets'])).toThrow(ForbiddenException);
});
