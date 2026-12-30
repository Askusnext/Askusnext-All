import { Header, StreamableFile,
  BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, Query,
  Req, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import type { Request } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsIn, IsInt, IsNotEmpty, IsNumber, IsObject, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested,
} from 'class-validator';
import { randomUUID } from 'crypto';
import { existsSync, mkdirSync } from 'fs';
import { diskStorage } from 'multer';
import { extname, join } from 'path';
import { ActivityService } from '../activity/activity.service';
import { AccessGuard, AuthUser, CurrentUser, JwtAuthGuard, Permissions, Roles } from '../common/access';
import { Role } from '../common/roles';
import { TICKET_STATUSES, TicketStatus } from './solutions.entities';
import { TicketsService } from './tickets.service';
import { CashbackDto } from './cashback';
import { EscalationService } from './escalation.service';
import { SENT_VIA, SENT_WHAT, type SentVia, type SentWhat } from './ticket-amounts';

const UPLOADS_DIR = join(__dirname, '..', '..', 'uploads');
if (!existsSync(UPLOADS_DIR)) mkdirSync(UPLOADS_DIR, { recursive: true });

const ALLOWED_EXT = ['.pdf', '.jpg', '.jpeg', '.png', '.xls', '.xlsx'];

class ReceiptDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(100_000_000)
  amount: number;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Choose the date the money came in.' })
  receivedOn?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  mode?: string;
}

class ReasonDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: 'Say why this entry is being cancelled.' })
  @MaxLength(500)
  reason: string;
}

class EscalateDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: 'Say why this is being escalated.' })
  @MaxLength(1000)
  reason: string;
}

class StatusDto {
  @IsIn(TICKET_STATUSES)
  status: TicketStatus;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  note?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CashbackDto)
  cashback?: CashbackDto;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  renewalDate?: string;
}

const FILE_KINDS = ['Insurance', 'RC', 'Aadhaar', 'PAN', 'VehiclePhoto', 'SalarySlip', 'BankStatement', 'ITR', 'IncomeProof', 'CardImage', 'PolicyCopy', 'PaymentProof', 'CashbackProof', 'CommissionProof', 'Other'] as const;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

class FileUploadDto {
  @IsIn(FILE_KINDS)
  kind: (typeof FILE_KINDS)[number];

  @IsString()
  contentType: string;

  @IsInt()
  @Min(1)
  @Max(MAX_FILE_BYTES)
  size: number;
}

class AddFileDto {
  @IsIn(FILE_KINDS)
  kind: (typeof FILE_KINDS)[number];

  @IsString()
  @MaxLength(200)
  key: string;

  @IsString()
  @MaxLength(255)
  fileName: string;

  @IsInt()
  @Min(1)
  @Max(MAX_FILE_BYTES)
  size: number;
}

/** This API's public address, used for the local fallback links when R2 is not configured. */
const apiBase = (req: Request) => process.env.PUBLIC_API_URL ?? `${req.protocol}://${req.get('host')}/api`;

class CommentDto {
  @IsString()
  @MaxLength(2000)
  note: string;
}

class PremiumIntimationLineDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(80)
  label: string;

  @IsNumber()
  @Min(-1_000_000)
  @Max(10_000_000)
  amount: number;
}

class PremiumIntimationDto {
  @IsOptional() @IsString() @MaxLength(40) zone?: string;
  @IsOptional() @IsString() @MaxLength(60) capacitySpecs?: string;
  @IsOptional() @IsString() @MaxLength(40) quoteRefNo?: string;
  @IsOptional() @IsString() @MaxLength(60) asOnDate?: string;
  @IsOptional() @IsInt() @Min(1) @Max(5) planYears?: number;
  @IsOptional() @IsInt() @Min(0) @Max(50) vehicleAgeYears?: number;
  @IsOptional() @IsString() @MaxLength(60) intermediary?: string;

  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => PremiumIntimationLineDto)
  odRows: PremiumIntimationLineDto[];

  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => PremiumIntimationLineDto)
  tpRows: PremiumIntimationLineDto[];

  @IsNumber()
  @Min(0)
  @Max(100)
  gstPercent: number;
}

class SentDto {
  @IsIn(Object.keys(SENT_WHAT)) what: SentWhat;
  @IsIn(Object.keys(SENT_VIA)) via: SentVia;
}

class QuoteAddonDto {
  @IsString() @IsNotEmpty() @MaxLength(40) label: string;
  @IsNumber() @Min(0) @Max(10_000_000) amount: number;
  @IsIn(['OD', 'TP']) side: 'OD' | 'TP';
}

class QuoteRowDto {
  @IsOptional() @IsString() @MaxLength(500) paymentLink?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(15) @ValidateNested({ each: true }) @Type(() => QuoteAddonDto) addons?: QuoteAddonDto[];
  @IsString() @IsNotEmpty() @MaxLength(60) insurer: string;
  @IsOptional() @IsString() @MaxLength(40) partner?: string;
  @IsOptional() @IsString() @MaxLength(40) policyType?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(100_000_000) idv?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(10_000_000) odPremium?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(10_000_000) tpPremium?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(10_000_000) policyAmount?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) odCommissionPct?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) tpCommissionPct?: number;
  @IsOptional() @IsString() @MaxLength(40) percentage?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(10_000_000) commission?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(10_000_000) margin?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) tdsPct?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(10_000_000) tds?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(10_000_000) offer?: number;
  @IsOptional() @IsBoolean() noOffer?: boolean;
  @IsOptional() @IsNumber() @Min(0) @Max(10_000_000) customOffer?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(10_000_000) payable?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(10_000_000) basicOd?: number;
  @IsOptional() @IsNumber() @Min(0) @Max(100) odDiscount?: number;
  @IsOptional() @IsString() @MaxLength(40) gridPoints?: string;
  @IsOptional() @IsNumber() @Min(0) @Max(1_000_000) activityPoints?: number;
}

class QuotationComparisonDto {
  @IsOptional() @IsString() @MaxLength(20) quoteDate?: string;
  @IsString() @IsNotEmpty({ message: 'Enter the SC/CC/GVW.' }) @MaxLength(30) ccGvw: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Add at least one insurance company.' })
  @ArrayMaxSize(15)
  @ValidateNested({ each: true })
  @Type(() => QuoteRowDto)
  rows: QuoteRowDto[];

  /** The quotations as they were when this person opened them, to notice someone else's changes. */
  @IsOptional() @IsObject() was?: Record<string, unknown>;
  @IsOptional() @IsBoolean() overwrite?: boolean;
}

@ApiTags('solutions-tickets')
@ApiBearerAuth()
@Controller('tickets')
@UseGuards(JwtAuthGuard, AccessGuard)
@Roles(Role.Employee, Role.Agent)
@Permissions('tickets')
export class TicketsController {
  constructor(
    private readonly tickets: TicketsService,
    private readonly activity: ActivityService,
    private readonly escalation: EscalationService,
  ) {}

  /** Records what a staff member did to a ticket. */
  private async track(user: AuthUser, id: string, action: string, summary: (label: string) => string, metadata?: Record<string, unknown>, known?: string) {
    let label = known ?? id;
    if (!known) {
      try { label = ((await this.tickets.findOne(id, user)) as { ticketNumber?: string }).ticketNumber ?? id; } catch { /* keep the id */ }
    }
    await this.activity.log(user, { module: 'tickets', action, entityType: 'ticket', entityId: id, entityLabel: label, summary: summary(label), metadata });
  }

  /** Staff sent something with amounts to the customer from their own app. */
  @Post(':id/sent')
  sent(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SentDto, @CurrentUser() user: AuthUser) {
    return this.tickets.recordSent(id, dto.what, dto.via, user);
  }

  @Post(':id/escalate')
  async escalate(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EscalateDto, @CurrentUser() user: AuthUser) {
    const out = await this.escalation.escalate(id, dto.reason, user);
    await this.track(user, id, 'ticket.escalated', (n) => `Escalated ${n}: ${dto.reason}`, { told: out.told });
    return out;
  }

  @Post(':id/quotation-link')
  quotationLink(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.tickets.quotationWebLink(id, user);
  }

  @Get()
  findAll(@Query() query: Record<string, string>, @CurrentUser() user: AuthUser) {
    return this.tickets.findAll(user, query);
  }

  @Get('vehicle-check')
  vehicleCheck(@CurrentUser() user: AuthUser, @Query('regNo') regNo = '') {
    return this.tickets.findVehicleTicket(regNo, user);
  }

  /** For a new endorsement, claim or support item: the policies we hold for this vehicle, the one in force first. */
  @Roles(Role.Employee)
  @Get('policy-lookup')
  policyLookup(@CurrentUser() user: AuthUser, @Query('regNo') regNo = '') {
    return this.tickets.policyLookup(regNo, user);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.tickets.findOne(id, user);
  }

  /** Staff, and Askus Partners for their own customers: the service limits what a partner may raise and fill in. */
  @Post()
  async create(@Body() body: Record<string, any>, @CurrentUser() user: AuthUser) {
    const t = (await this.tickets.create(body, user)) as { id: string; ticketNumber?: string };
    await this.track(user, t.id, 'ticket.created', (l) => `Created ticket ${l}`, { type: body.ticketType, priority: body.priority }, t.ticketNumber);
    return t;
  }

  /** A partner may only finish their own draft; the service refuses the rest. */
  @Patch(':id')
  patch(@Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, any>, @CurrentUser() user: AuthUser) {
    return this.update(id, body, user);
  }

  @Put(':id')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, any>, @CurrentUser() user: AuthUser) {
    const t = (await this.tickets.update(id, body, user)) as { ticketNumber?: string };
    const fields = Object.keys(body ?? {}).filter((k) => !['note'].includes(k)).slice(0, 12);
    await this.track(user, id, 'ticket.updated', (l) => `Updated ticket ${l}${body.status ? ` (status ${body.status})` : ''}`, { fields, status: body.status, assignedToName: body.assignedToName }, t.ticketNumber);
    return t;
  }

  @Roles(Role.Employee)
  @Put(':id/status')
  async updateStatus(@Param('id', ParseUUIDPipe) id: string, @Body() dto: StatusDto, @CurrentUser() user: AuthUser) {
    const r = await this.tickets.updateStatus(id, dto.status, dto.note, user, dto.cashback, dto.renewalDate);
    await this.track(user, id, 'ticket.status_changed', (l) => `Ticket ${l}: status changed to ${dto.status}`, { status: dto.status, note: dto.note });
    return r;
  }

  @Roles(Role.Employee)
  @Put(':id/payment')
  async updatePayment(@Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, any>, @CurrentUser() user: AuthUser) {
    const r = await this.tickets.updatePayment(id, body, user);
    await this.track(user, id, 'ticket.payment_updated', (l) => `Ticket ${l}: payment ${body.paymentStatus ?? 'updated'}`, { paymentStatus: body.paymentStatus, amount: body.amount });
    return r;
  }

  @Roles(Role.Employee)
  @Post(':id/payment/receipts')
  async addReceipt(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReceiptDto, @CurrentUser() user: AuthUser) {
    const r = await this.tickets.addReceipt(id, dto, user);
    await this.track(user, id, 'ticket.payment_updated', (l) => `Ticket ${l}: money received from the customer`, { amount: dto.amount });
    return r;
  }

  @Roles(Role.Employee)
  @Put(':id/payment/receipts/:receiptId/cancel')
  async cancelReceipt(@Param('id', ParseUUIDPipe) id: string, @Param('receiptId') receiptId: string, @Body() dto: ReasonDto, @CurrentUser() user: AuthUser) {
    const r = await this.tickets.cancelReceipt(id, receiptId, dto.reason, user);
    await this.track(user, id, 'ticket.payment_updated', (l) => `Ticket ${l}: cancelled an entry of money received`, { reason: dto.reason });
    return r;
  }

  /** `/comment` is kept for the existing screens; `/comments` is the documented name. */
  @Post(':id/comments')
  comments(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CommentDto, @CurrentUser() user: AuthUser) {
    return this.addComment(id, dto, user);
  }

  @Post(':id/comment')
  async addComment(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CommentDto, @CurrentUser() user: AuthUser) {
    const r = await this.tickets.addComment(id, dto.note, user);
    await this.track(user, id, 'ticket.commented', (l) => `Ticket ${l}: added a comment`, { note: dto.note.slice(0, 200) });
    return r;
  }

  @Roles(Role.Employee)
  @Put(':id/premium-intimation')
  async savePremiumIntimation(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PremiumIntimationDto, @CurrentUser() user: AuthUser) {
    const r = await this.tickets.savePremiumIntimation(id, dto, user);
    await this.track(user, id, 'ticket.premium_intimation_generated', (l) => `Ticket ${l}: generated Premium Intimation`, { gstPercent: dto.gstPercent });
    return r;
  }

  @Roles(Role.Employee)
  @Put(':id/quotation-comparison')
  async saveQuotationComparison(@Param('id', ParseUUIDPipe) id: string, @Body() dto: QuotationComparisonDto, @CurrentUser() user: AuthUser) {
    const r = await this.tickets.saveQuotationComparison(id, dto, user);
    await this.track(user, id, 'ticket.quotations_generated', (l) => `Ticket ${l}: generated ${dto.rows.length} insurance quotations`, { quotes: dto.rows.length });
    return r;
  }

  @Post(':id/files/upload-url')
  fileUploadUrl(@Param('id', ParseUUIDPipe) id: string, @Body() dto: FileUploadDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.tickets.fileUploadUrl(id, dto, user, apiBase(req));
  }

  @Post(':id/files')
  async addFile(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddFileDto, @CurrentUser() user: AuthUser) {
    const r = await this.tickets.addFile(id, dto, user);
    await this.track(user, id, 'ticket.document_added', (l) => `Ticket ${l}: attached ${dto.kind}`, { type: dto.kind });
    return r;
  }

  @Get(':id/quotation-preview.png')
  @Header('Cache-Control', 'private, no-store')
  async quotationPreview(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return new StreamableFile(await this.tickets.quotationPreviewPng(id, user), { type: 'image/png', disposition: 'inline; filename="quotation.png"' });
  }

  @Get(':id/files/:docId/customer-file')
  @Header('Cache-Control', 'private, no-store')
  async customerFile(@Param('id', ParseUUIDPipe) id: string, @Param('docId') docId: string, @CurrentUser() user: AuthUser, @Req() req: Request) {
    const { fileName, bytes } = await this.tickets.customerFile(id, docId, user, apiBase(req));
    return new StreamableFile(bytes, { type: 'application/pdf', disposition: `inline; filename="${fileName.replace(/[^\w.-]/g, '_')}"` });
  }

  @Post(':id/files/:docId/customer-link')
  customerLink(@Param('id', ParseUUIDPipe) id: string, @Param('docId') docId: string, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.tickets.customerShareLink(id, docId, user, apiBase(req));
  }

  @Get(':id/files/:docId/url')
  fileUrl(@Param('id', ParseUUIDPipe) id: string, @Param('docId') docId: string, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.tickets.fileDownloadUrl(id, docId, user, apiBase(req));
  }

  @Post(':id/documents')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: diskStorage({
        destination: UPLOADS_DIR,
        filename: (_req, file, cb) => cb(null, `${randomUUID()}${extname(file.originalname).toLowerCase()}`),
      }),
      fileFilter: (_req, file, cb) =>
        ALLOWED_EXT.includes(extname(file.originalname).toLowerCase())
          ? cb(null, true)
          : cb(new BadRequestException('Only PDF, JPG, PNG and Excel files are allowed'), false),
      limits: { fileSize: 10 * 1024 * 1024 },
    }),
  )
  async addDocument(
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File,
    @Body('type') type: string,
    @CurrentUser() user: AuthUser,
  ) {
    if (!file) throw new BadRequestException('file is required');
    const r = await this.tickets.addDocument(id, file, type, user);
    await this.track(user, id, 'ticket.document_added', (l) => `Ticket ${l}: attached ${file.originalname}`, { type });
    return r;
  }

  @Roles(Role.Employee)
  @Delete(':id/documents/:docId')
  async deleteDocument(@Param('id', ParseUUIDPipe) id: string, @Param('docId') docId: string, @CurrentUser() user: AuthUser) {
    const r = await this.tickets.deleteDocument(id, docId, user);
    await this.track(user, id, 'ticket.document_removed', (l) => `Ticket ${l}: removed a document`, { docId });
    return r;
  }

  /** Anyone may discard their own draft; it was never a real work item. */
  @Delete(':id/draft')
  discardDraft(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.tickets.discardDraft(id, user);
  }

  /** Permanent delete (admins only). */
  @Roles(Role.Admin)
  @Delete(':id')
  async remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    const r = await this.tickets.remove(id, user);
    // Logged only once it has really happened; the item number is passed in because the row no longer exists.
    await this.track(user, id, 'ticket.deleted', (l) => `Permanently deleted ticket ${l}`, undefined, r.ticketNumber);
    return r;
  }
}
