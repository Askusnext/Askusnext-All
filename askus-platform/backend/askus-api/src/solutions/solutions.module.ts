import { CashfreeWebhookController, PublicQuotationController } from './public-quotation.controller';
import { QuotationPaymentService } from './quotation-payment.service';
import { ProductOrder } from './product-order.entity';
import { ProductOrdersController, PublicProductsController } from './product-orders.controller';
import { ProductOrdersService } from './product-orders.service';
import { LoanDetails } from './loan-details.entities';
import { InsuranceDetails, InsuranceNominee } from './insurance-details.entities';
import { Module } from '@nestjs/common';
import { User } from '../identity/identity.entities';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AttendanceController } from './attendance.controller';
import { AttendanceRecordsController, HolidaysController } from './attendance-records.controller';
import { AttendanceRecordsService } from './attendance-records.service';
import { LocationPing, TrackingConsent, WorkSession } from './attendance.entities';
import { CalendarController, CalendarPublicController, MeetingsController } from './calendar.controller';
import { ActivityFeedItem, CalendarConnection, Meeting, MeetingAttendee, TeamMember } from './calendar.entities';
import { CalendarService } from './calendar.service';
import { LeadsController, LeadsPublicController } from './leads.controller';
import { PublicEnquiryController } from './public-enquiry.controller';
import { PublicEnquiryService } from './public-enquiry.service';
import { CommissionRule, Lead, LeadDocument, LeadEvent, LeadNotification } from './leads.entities';
import { RenewalReminderService } from './renewal-reminder.service';
import { RenewalListService } from './renewal-list.service';
import { RenewalListSend } from './calendar.entities';
import { RecurringTicketsService } from './recurring-tickets.service';
import { LeadsNotifyService } from './leads-notify.service';
import { LeadsService } from './leads.service';
import { LeaveController } from './leave.controller';
import { AgentController, DeviceAuthGuard, TimeController, WorkReportsController } from './monitoring.controller';
import { ActivityHeartbeat, ActivitySession, AgentPairingCode, DailySummary, DeviceToken, MonitoringConsent, MonitoringSetting } from './monitoring.entities';
import { MonitoringService } from './monitoring.service';
import { AttendanceConfig, AttendanceRecord, Holiday, LeaveBalance, LeaveRequest, LeaveType, WeekOffRule } from './leave.entities';
import { LeaveService } from './leave.service';
import { AttendanceService } from './attendance.service';
import { CounterService } from './counter.service';
import { CustomerTicketsController } from './customer-tickets.controller';
import { CustomerTicketsService } from './customer-tickets.service';
import { CompanyExpense } from './company-expense.entities';
import { CompanyPerformanceController } from './company-performance.controller';
import { CompanyPerformanceService } from './company-performance.service';
import { DashboardController } from './dashboard.controller';
import { DashboardService } from './dashboard.service';
import { KbController } from './kb.controller';
import { KbService } from './kb.service';
import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import { Counter, KBArticle, SolutionsCustomer, SolutionsVehicle, Ticket, Timesheet } from './solutions.entities';
import { TicketAccessService } from './ticket-access.service';
import { PendingWorkController } from './pending-work.controller';
import { FollowUpDone } from './pending-work.entities';
import { PendingWorkService } from './pending-work.service';
import { TicketReportsController } from './ticket-reports.controller';
import { EscalationService } from './escalation.service';
import { TicketReportsService } from './ticket-reports.service';
import { TicketComment, TicketHistory } from './ticketing.entities';
import { TicketsController } from './tickets.controller';
import { TicketsService } from './tickets.service';
import { TimesheetController } from './timesheet.controller';
import { TimesheetService } from './timesheet.service';
import { PresenceConsent, PresenceCurrent, PresenceSession, PresenceTransition, StaffAssignmentAudit } from './presence.entities';
import { PresenceController } from './presence.controller';
import { PresenceGateway } from './presence.gateway';
import { PresenceLinkGateway } from './presence-link.gateway';
import { PresenceService } from './presence.service';
import { PresenceBus, StaffHierarchyService } from './staff-hierarchy.service';
import { UsersController } from './users.controller';
import { UsersService } from './users.service';

// AskUs Solutions ticket management (migrated from the standalone TMS backend).
@Module({
  imports: [TypeOrmModule.forFeature([Ticket, SolutionsCustomer, SolutionsVehicle, Counter, Timesheet, KBArticle, TrackingConsent, WorkSession, LocationPing,
    LeaveType, LeaveBalance, LeaveRequest, Holiday, AttendanceRecord, AttendanceConfig, WeekOffRule, User,
    ActivityHeartbeat, ActivitySession, DailySummary, DeviceToken, AgentPairingCode, MonitoringConsent, MonitoringSetting,
    CalendarConnection, Meeting, MeetingAttendee, ActivityFeedItem, RenewalListSend, TeamMember, TicketHistory, TicketComment, InsuranceDetails, InsuranceNominee, LoanDetails,
    Lead, LeadEvent, LeadDocument, LeadNotification, CommissionRule,
    StaffAssignmentAudit, PresenceConsent, PresenceSession, PresenceCurrent, PresenceTransition, ProductOrder, CompanyExpense, FollowUpDone])],
  controllers: [
    TicketsController,
    TicketReportsController,
    PendingWorkController,
    LeadsController,
    LeadsPublicController,
    PublicEnquiryController,
    PublicQuotationController,
    CashfreeWebhookController,
    PublicProductsController,
    ProductOrdersController,
    CustomerTicketsController,
    DashboardController,
    CompanyPerformanceController,
    TimesheetController,
    AttendanceController,
    AttendanceRecordsController,
    LeaveController,
    HolidaysController,
    AgentController,
    TimeController,
    WorkReportsController,
    CalendarController,
    CalendarPublicController,
    MeetingsController,
    KbController,
    PaymentsController,
    UsersController,
    PresenceController,
  ],
  providers: [
    CounterService,
    TicketsService,
    TicketAccessService,
    TicketReportsService,
    EscalationService,
    LeadsService,
    LeadsNotifyService,
    RenewalReminderService,
    RenewalListService,
    PendingWorkService,
    RecurringTicketsService,
    PublicEnquiryService,
    CustomerTicketsService,
    DashboardService,
    CompanyPerformanceService,
    TimesheetService,
    AttendanceService,
    AttendanceRecordsService,
    LeaveService,
    MonitoringService,
    CalendarService,
    DeviceAuthGuard,
    KbService,
    PaymentsService,
    QuotationPaymentService,
    ProductOrdersService,
    UsersService,
    PresenceBus,
    StaffHierarchyService,
    PresenceService,
    PresenceGateway,
    PresenceLinkGateway,
  ],
  exports: [StaffHierarchyService, PresenceGateway],
})
export class SolutionsModule {}
