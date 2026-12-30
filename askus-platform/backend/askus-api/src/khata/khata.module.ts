import {
  BadRequestException, Body, Controller, Delete, Get, Headers, HttpCode, Logger, Module, OnModuleInit, Param, ParseUUIDPipe, Patch, Post, Put, Query, RawBodyRequest, Req, Res, StreamableFile, UnauthorizedException, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiExcludeController, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import type { Request, Response } from 'express';
import { Db, Row, shopScope } from './common/db';
import { Queue } from './common/queue';
import { Storage } from './common/storage';
import { AuthUser, CurrentUser, JwtAuthGuard, KhataLogin, KhataLoginController, SignedInGuard } from './login';
import { Can, Ctx, Shop, ShopGuard, ShopRoute, ShopScope } from './access';
import { ApprovalsService } from './approvals.service';
import { BackupService, MAX_BACKUP_MB } from './backup.service';
import { BillReadingService } from './bill-reading.service';
import { BillsService } from './bills.service';
import { CoreService } from './core.service';
import { CouponsService } from './coupons.service';
import { CustomersService } from './customers.service';
import { billPdf, labelsPdf, reportPdf, reportXlsx, sampleBill, slipPdf } from './documents';
import {
  ApprovalDto, AttendanceDto, BillDto, BillLookQuery, BillPaymentDto, BillQuery, BusinessDto, BusinessPatch, CashDto, CashQuery, ClosingDto, CouponCheckDto, CouponDto, DecisionDto, DoneDto, DraftDto, EmployeeDto, EmployeePatch, EntryDto, ExportDto, HomeDto, ImportPartiesDto, ItemGroupDto, ItemPatch, ItemQuery, LabelsDto,
  LocationDto, MemberDto, MemberPatch, NewItemDto, NewPartyDto, NoteDto, OrderStatusDto, PageQuery, PartyPatch, PartyQuery, PinDto, PlanDto, PointsDto, PriceListDto, PurchaseOrderDto, RangeQuery, ReadBillDto, ReceiveDto, RemindDto, ReminderRuleDto, RoleDto,
  ShareDto, StaffPayDto, StockDto, StoreBillDto, StoreCouponDto, StoreDto, StoreOrderDto, TicketDto, TicketMessageDto, TransferDto,
} from './dto';
import { EXTRA_CONTROLLERS } from './extras.controllers';
import { GatewayService } from './gateway.service';
import { HELP } from './help';
import { BACKUP, JobsService } from './jobs.service';
import { MessagingService, signed } from './messaging.service';
import { OrdersService } from './orders.service';
import { KeyGuard, KeysService } from './outside';
import { PlansService } from './plans.service';
import { PushService } from './push.service';
import { RatingsService } from './ratings.service';
import { REPORTS, ReportsService } from './reports.service';
import { ShiftsService } from './shifts.service';
import { StaffService } from './staff.service';
import { StockService } from './stock.service';
import { SupportGuard, SupportService } from './support.service';
import { taxLine } from './tax';
import { UpcomingService } from './upcoming.service';

const Id = () => Param('id', ParseUUIDPipe);
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
/** Reports longer than this are made in the background instead of keeping the page waiting. */
const LONG = 5000;
function send(res: Response, data: Buffer, type: string, name: string) {
  const safe = name.replace(/[^\w-]+/g, '-');
  res.set({ 'Content-Type': type, 'Content-Disposition': `attachment; filename="${safe}.${type === XLSX ? 'xlsx' : type === BACKUP ? 'khata' : 'pdf'}"` });
  return new StreamableFile(data);
}
function photo(res: Response, f: { mime: string; data: Buffer }, open: 'private' | 'public') {
  res.set({ 'Content-Type': f.mime, 'Cache-Control': `${open}, max-age=31536000, immutable` });
  return new StreamableFile(f.data);
}

@ApiTags('shops') @ApiBearerAuth() @UseGuards(SignedInGuard) @Controller('businesses')
class ShopsController {
  constructor(private readonly core: CoreService, private readonly backup: BackupService) {}
  @Get() list(@CurrentUser() u: AuthUser) { return this.core.myShops(u.id); }
  @Post() create(@CurrentUser() u: AuthUser, @Body() d: BusinessDto) { return this.core.createShop(u, d); }
  /** Loads a backup back as a new shop. */
  @Throttle({ default: { limit: 4, ttl: 60_000 } }) @Post('restore') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_BACKUP_MB * 1024 * 1024, files: 1 } }))
  restore(@CurrentUser() u: AuthUser, @UploadedFile() f?: Express.Multer.File) { return this.backup.restore(u, f?.buffer); }
}

/** Pages anyone with the link can open. */
@ApiTags('public') @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Controller('public')
class PublicController {
  constructor(private readonly core: CoreService, private readonly reports: ReportsService, private readonly orders: OrdersService) {}
  @Get('statement/:token') statement(@Param('token') t: string) { return this.core.publicStatement(t); }
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Post('statement/:token') @HttpCode(200) unlock(@Param('token') t: string, @Body() d: PinDto) { return this.core.publicStatement(t, d.pin); }
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Post('statement/:token/pdf') @HttpCode(200)
  async pdf(@Param('token') t: string, @Body() d: PinDto, @Res({ passthrough: true }) res: Response) {
    const p = await this.core.openLink(t, d.pin);
    const r = await shopScope.run(p.businessId, () => this.reports.build({ bid: p.businessId } as Ctx, 'statement', '2000-01-01', undefined, p.id));
    return send(res, await reportPdf({ ...r, subtitle: 'All entries' }), 'application/pdf', r.title);
  }

  @Get('store/:slug') store(@Param('slug') s: string) { return this.orders.publicStore(s); }
  @Throttle({ default: { limit: 600, ttl: 60_000 } }) @Get('store/:slug/photo/:id')
  async photo(@Param('slug') s: string, @Id() id: string, @Res({ passthrough: true }) res: Response) {
    const f = await this.orders.publicPhoto(s, id);
    res.set('Cross-Origin-Resource-Policy', 'cross-origin');
    return photo(res, f, 'public');
  }
  @Throttle({ default: { limit: 6, ttl: 60_000 } }) @Post('store/:slug/orders') order(@Param('slug') s: string, @Body() d: StoreOrderDto) { return this.orders.placeOrder(s, d); }
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Post('store/:slug/coupon') @HttpCode(200) coupon(@Param('slug') s: string, @Body() d: StoreCouponDto) { return this.orders.tryCoupon(s, d); }
  @Get('help') help() { return HELP; }
  @Get('orders/:token') track(@Param('token') t: string) { return this.orders.trackOrder(t); }
}

/** Messages from other companies' servers. Each is believed only if its signature matches our secret. */
@ApiExcludeController() @Controller('webhooks')
class WebhooksController {
  constructor(private readonly messaging: MessagingService, private readonly plans: PlansService, private readonly config: ConfigService) {}
  @Get('whatsapp') verify(@Query() q: Record<string, string>) {
    const answer = this.messaging.verifyHook(q);
    if (!answer) throw new UnauthorizedException();
    return answer;
  }
  @Post('whatsapp') @HttpCode(200) async whatsapp(@Req() req: RawBodyRequest<Request>, @Headers('x-hub-signature-256') sig?: string) {
    if (!this.messaging.isFromWhatsapp(req.rawBody, sig)) throw new UnauthorizedException();
    await this.messaging.statuses(req.body);
    return { ok: true };
  }
  @Post('razorpay') @HttpCode(200) async razorpay(@Req() req: RawBodyRequest<Request>, @Headers('x-razorpay-signature') sig?: string) {
    if (!signed(req.rawBody, this.config.get<string>('KHATA_RAZORPAY_WEBHOOK_SECRET')?.trim(), sig)) throw new UnauthorizedException();
    const b = req.body as { event?: string; payload?: { payment_link?: { entity?: { id: string } }; payment?: { entity?: { id: string; amount: number } } } };
    const link = b.payload?.payment_link?.entity, pay = b.payload?.payment?.entity;
    if (b.event === 'payment_link.paid' && link && pay) await this.plans.paid(link.id, pay.id, pay.amount);
    return { ok: true };
  }
}

@ApiTags('khata') @ApiBearerAuth() @ShopRoute() @Controller('businesses/:bid')
class KhataController {
  constructor(private readonly core: CoreService, private readonly reports: ReportsService, private readonly jobs: JobsService) {}

  @Patch() @Can('shop') patch(@Shop() c: Ctx, @Body() d: BusinessPatch) { return this.core.patchShop(c, d); }
  @Delete() @HttpCode(204) @Can('owner') remove(@Shop() c: Ctx) { return this.core.deleteShop(c); }

  @Get('team') @Can('shop') team(@Shop() c: Ctx) { return this.core.team(c); }
  @Post('team') @Can('owner') addMember(@Shop() c: Ctx, @Body() d: MemberDto) { return this.core.addMember(c, d); }
  @Patch('team/:id') @Can('owner') patchMember(@Shop() c: Ctx, @Id() id: string, @Body() d: MemberPatch) { return this.core.patchMember(c, id, d); }
  @Delete('team/:id') @HttpCode(204) @Can('owner') removeMember(@Shop() c: Ctx, @Id() id: string) { return this.core.removeMember(c, id); }
  @Get('roles') @Can('shop') roles(@Shop() c: Ctx) { return this.core.roles(c); }
  @Post('roles') @Can('owner') addRole(@Shop() c: Ctx, @Body() d: RoleDto) { return this.core.saveRole(c, d); }
  @Put('roles/:id') @Can('owner') saveRole(@Shop() c: Ctx, @Id() id: string, @Body() d: RoleDto) { return this.core.saveRole(c, d, id); }
  @Delete('roles/:id') @HttpCode(204) @Can('owner') removeRole(@Shop() c: Ctx, @Id() id: string) { return this.core.removeRole(c, id); }
  @Get('activity') @Can('shop') activity(@Shop() c: Ctx, @Query() q: PageQuery) { return this.core.activity(c, q); }

  @Get('dashboard') @Can('reports') dashboard(@Shop() c: Ctx, @Query() q: RangeQuery) { return this.reports.dashboard(c, q.from, q.to); }
  @Put('home') @Can('reports') home(@Shop() c: Ctx, @Body() d: HomeDto) { return this.reports.saveHome(c, d); }

  @Get('parties') parties(@Shop() c: Ctx, @Query() q: PartyQuery) { return this.core.parties(c, q); }
  @Post('parties') addParty(@Shop() c: Ctx, @Body() d: NewPartyDto) { return this.core.createParty(c, d); }
  @Post('parties/import') @Can('entries') importParties(@Shop() c: Ctx, @Body() d: ImportPartiesDto) { return this.core.importParties(c, d.rows); }
  @Get('parties/:id') party(@Shop() c: Ctx, @Id() id: string) { return this.core.party(c, id); }
  @Patch('parties/:id') patchParty(@Shop() c: Ctx, @Id() id: string, @Body() d: PartyPatch) { return this.core.patchParty(c, id, d); }
  @Delete('parties/:id') @Can('entries') archiveParty(@Shop() c: Ctx, @Id() id: string) { return this.core.archiveParty(c, id, true); }
  @Post('parties/:id/restore') @Can('entries') restoreParty(@Shop() c: Ctx, @Id() id: string) { return this.core.archiveParty(c, id, false); }
  @Post('parties/:id/reset-link') @Can('entries') resetLink(@Shop() c: Ctx, @Id() id: string) { return this.core.resetShare(c, id); }
  @Patch('parties/:id/link') @Can('entries') shareRules(@Shop() c: Ctx, @Id() id: string, @Body() d: ShareDto) { return this.core.shareRules(c, id, d); }
  @Get('parties/:id/entries') entries(@Shop() c: Ctx, @Id() id: string, @Query() q: PageQuery) { return this.core.entries(c, id, q); }
  @Post('parties/:id/entries') addEntry(@Shop() c: Ctx, @Id() id: string, @Body() d: EntryDto) { return this.core.addEntry(c, id, d); }
  @Get('entries/:id/history') history(@Shop() c: Ctx, @Id() id: string) { return this.core.history(c, id); }
  @Patch('entries/:id') @Can('entries') editEntry(@Shop() c: Ctx, @Id() id: string, @Body() d: EntryDto) { return this.core.editEntry(c, id, d); }
  @Delete('entries/:id') @HttpCode(204) @Can('entries') voidEntry(@Shop() c: Ctx, @Id() id: string) { return this.core.voidEntry(c, id); }

  @Get('reminders') reminders(@Shop() c: Ctx) { return this.jobs.reminders(c); }
  @Post('reminders') remind(@Shop() c: Ctx, @Body() d: RemindDto) { return this.core.remind(c, d); }
  @Get('reminders/rule') @Can('shop') rule(@Shop() c: Ctx) { return this.jobs.rule(c); }
  @Put('reminders/rule') @Can('shop') saveRule(@Shop() c: Ctx, @Body() d: ReminderRuleDto) { return this.jobs.saveRule(c, d); }
  @Post('reminders/:id/opened') @HttpCode(204) opened(@Shop() c: Ctx, @Id() id: string) { return this.jobs.opened(c, id); }
  @Get('notifications') notifications(@Shop() c: Ctx) { return this.jobs.notifications(c); }
  @Post('notifications/seen') @HttpCode(204) seen(@Shop() c: Ctx) { return this.jobs.seen(c); }

  @Get('cash') @Can('money') cash(@Shop() c: Ctx, @Query() q: CashQuery) { return this.core.cash(c, q); }
  @Post('cash') @Can('money') addCash(@Shop() c: Ctx, @Body() d: CashDto) { return this.core.addCash(c, d); }
  @Patch('cash/:id') @Can('money') editCash(@Shop() c: Ctx, @Id() id: string, @Body() d: CashDto) { return this.core.editCash(c, id, d); }
  @Delete('cash/:id') @HttpCode(204) @Can('money') voidCash(@Shop() c: Ctx, @Id() id: string) { return this.core.voidCash(c, id); }
  @Get('closings') @Can('money') closings(@Shop() c: Ctx) { return this.core.closings(c); }
  @Get('closings/:day') @Can('money') closing(@Shop() c: Ctx, @Param('day') day: string) { return this.core.closing(c, aDay(day)); }
  @Post('closings') @Can('money') closeDay(@Shop() c: Ctx, @Body() d: ClosingDto) { return this.core.closeDay(c, d); }
  @Delete('closings/:day') @Can('money') openDay(@Shop() c: Ctx, @Param('day') day: string) { return this.core.openDay(c, aDay(day)); }

  @Post('files') @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 3 * 1024 * 1024, files: 1 } }))
  upload(@Shop() c: Ctx, @UploadedFile() f?: Express.Multer.File) { return this.core.saveFile(c, f); }
  @Get('files/:id') async file(@Shop() c: Ctx, @Id() id: string, @Res({ passthrough: true }) res: Response) { return photo(res, await this.core.file(c, id), 'private'); }

  @Get('reports') @Can('reports') list() { return REPORTS; }
  /** Staff may open one customer's statement, which they can already see, but no shop-wide report. */
  @Get('statement/:id') async statement(@Shop() c: Ctx, @Id() id: string, @Query() q: RangeQuery, @Res({ passthrough: true }) res: Response) {
    const r = await this.reports.build(c, 'statement', q.from ?? '2000-01-01', q.to, id);
    return send(res, await reportPdf(q.from ? r : { ...r, subtitle: 'All entries' }), 'application/pdf', r.title);
  }
  @Get('reports/:key') @Can('reports')
  async report(@Shop() c: Ctx, @Param('key') key: string, @Query('from') from: string, @Query('to') to: string, @Query('partyId') partyId: string, @Query('format') format: string, @Res({ passthrough: true }) res: Response) {
    for (const d of [from, to]) if (d) aDay(d);
    if (partyId && !/^[0-9a-f-]{36}$/i.test(partyId)) throw new BadRequestException('Choose a customer or supplier');
    const r = await this.reports.build(c, key, from || undefined, to || undefined, partyId || undefined);
    if (format !== 'pdf' && format !== 'xlsx') return { ...r, rows: r.rows.slice(0, LONG), rowCount: r.rows.length };
    if (r.rows.length > LONG) {
      res.status(202);
      return { queued: true, ...(await this.jobs.askExport(c, { report: key, format, from: from || undefined, to: to || undefined, partyId: partyId || undefined })) };
    }
    return format === 'pdf' ? send(res, await reportPdf(r), 'application/pdf', r.title) : send(res, await reportXlsx(r), XLSX, r.title);
  }
  @Get('exports') @Can('reports') exports(@Shop() c: Ctx) { return this.jobs.exports(c); }
  @Post('exports') @Can('reports') askExport(@Shop() c: Ctx, @Body() d: ExportDto) {
    if (d.report === 'everything' && c.role === 'STAFF') throw new BadRequestException('Only the owner or a manager can download everything');
    return this.jobs.askExport(c, d);
  }
  @Get('exports/:id/file') @Can('reports') async exportFile(@Shop() c: Ctx, @Id() id: string, @Res({ passthrough: true }) res: Response) {
    const f = await this.jobs.exportFile(c, id);
    return send(res, f.data, f.mime, f.title);
  }
}
function aDay(d: string) {
  if (!/^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(d) || new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) !== d) throw new BadRequestException('Dates must look like 2026-04-30');
  return d;
}

@ApiTags('customers') @ApiBearerAuth() @ShopRoute() @Controller('businesses/:bid')
class CustomersController {
  constructor(private readonly svc: CustomersService) {}
  @Get('parties/:id/profile') profile(@Shop() c: Ctx, @Id() id: string) { return this.svc.profile(c, id); }
  @Post('parties/:id/notes') addNote(@Shop() c: Ctx, @Id() id: string, @Body() d: NoteDto) { return this.svc.addNote(c, id, d); }
  @Post('parties/:id/points') usePoints(@Shop() c: Ctx, @Id() id: string, @Body() d: PointsDto) { return this.svc.usePoints(c, id, d); }
  @Patch('notes/:id') doneNote(@Shop() c: Ctx, @Id() id: string, @Body() d: DoneDto) { return this.svc.doneNote(c, id, d.done); }
  @Delete('notes/:id') @HttpCode(204) removeNote(@Shop() c: Ctx, @Id() id: string) { return this.svc.removeNote(c, id); }
  @Get('follow-ups') followUps(@Shop() c: Ctx) { return this.svc.followUps(c); }
  @Get('tags') tags(@Shop() c: Ctx) { return this.svc.tags(c); }
  @Get('insights') @Can('reports') insights(@Shop() c: Ctx, @Query() q: RangeQuery) { return this.svc.insights(c, q.from, q.to); }
}

@ApiTags('stock') @ApiBearerAuth() @ShopRoute() @Controller('businesses/:bid')
class StockController {
  constructor(private readonly svc: StockService) {}
  @Get('items') items(@Shop() c: Ctx, @Query() q: ItemQuery) { return this.svc.items(c, q); }
  @Post('items') @Can('items') addItem(@Shop() c: Ctx, @Body() d: NewItemDto) { return this.svc.createItem(c, d); }
  @Post('items/labels') @HttpCode(200) @Can('items') async labels(@Shop() c: Ctx, @Body() d: LabelsDto, @Res({ passthrough: true }) res: Response) {
    // The label shows what the buyer pays, GST included.
    return send(res, await labelsPdf(await this.svc.labels(c, d), (i: Row) => taxLine({ qtyMilli: 1000, pricePaise: i.salePricePaise, discountPaise: 0, taxInclusive: i.taxInclusive, gstBps: i.gstBps }, false).totalPaise, d.code === 'QR'), 'application/pdf', d.code === 'QR' ? 'QR labels' : 'Barcode labels');
  }
  @Get('item-groups/:id') group(@Shop() c: Ctx, @Id() id: string) { return this.svc.group(c, id); }
  @Post('item-groups') @Can('items') addGroup(@Shop() c: Ctx, @Body() d: ItemGroupDto) { return this.svc.saveGroup(c, d); }
  @Put('item-groups/:id') @Can('items') saveGroup(@Shop() c: Ctx, @Id() id: string, @Body() d: ItemGroupDto) { return this.svc.saveGroup(c, d, id); }
  @Get('items/:id') item(@Shop() c: Ctx, @Id() id: string) { return this.svc.item(c, id); }
  @Patch('items/:id') @Can('items') patchItem(@Shop() c: Ctx, @Id() id: string, @Body() d: ItemPatch) { return this.svc.patchItem(c, id, d); }
  @Delete('items/:id') @Can('items') archiveItem(@Shop() c: Ctx, @Id() id: string) { return this.svc.archiveItem(c, id, true); }
  @Post('items/:id/restore') @Can('items') restoreItem(@Shop() c: Ctx, @Id() id: string) { return this.svc.archiveItem(c, id, false); }
  /** What each supplier charged, for people who order stock. */
  @Get('items/:id/suppliers') @Can('orders') suppliers(@Shop() c: Ctx, @Id() id: string) { return this.svc.supplierPrices(c, { itemId: id }); }
  @Post('items/:id/stock') @Can('items') stock(@Shop() c: Ctx, @Id() id: string, @Body() d: StockDto) { return this.svc.adjustStock(c, id, d); }
  @Post('items/:id/barcode') @Can('items') barcode(@Shop() c: Ctx, @Id() id: string) { return this.svc.makeBarcode(c, id); }

  @Get('locations') locations(@Shop() c: Ctx) { return this.svc.locations(c); }
  @Post('locations') @Can('items') addLocation(@Shop() c: Ctx, @Body() d: LocationDto) { return this.svc.saveLocation(c, d.name); }
  @Patch('locations/:id') @Can('items') renameLocation(@Shop() c: Ctx, @Id() id: string, @Body() d: LocationDto) { return this.svc.saveLocation(c, d.name, id); }
  @Delete('locations/:id') @HttpCode(204) @Can('items') removeLocation(@Shop() c: Ctx, @Id() id: string) { return this.svc.removeLocation(c, id); }
  @Get('transfers') transfers(@Shop() c: Ctx) { return this.svc.transfers(c); }
  @Post('transfers') @Can('items') transfer(@Shop() c: Ctx, @Body() d: TransferDto) { return this.svc.transfer(c, d); }

  @Get('price-lists') priceLists(@Shop() c: Ctx) { return this.svc.priceLists(c); }
  @Post('price-lists') @Can('items') addPriceList(@Shop() c: Ctx, @Body() d: PriceListDto) { return this.svc.savePriceList(c, d); }
  @Get('price-lists/:id') priceList(@Shop() c: Ctx, @Id() id: string) { return this.svc.priceList(c, id); }
  @Put('price-lists/:id') @Can('items') savePriceList(@Shop() c: Ctx, @Id() id: string, @Body() d: PriceListDto) { return this.svc.savePriceList(c, d, id); }
  @Delete('price-lists/:id') @HttpCode(204) @Can('items') removePriceList(@Shop() c: Ctx, @Id() id: string) { return this.svc.removePriceList(c, id); }
}

@ApiTags('billing') @ApiBearerAuth() @ShopRoute() @Controller('businesses/:bid')
class BillingController {
  constructor(private readonly svc: BillsService, private readonly orders: OrdersService, private readonly core: CoreService, private readonly db: Db, private readonly reading: BillReadingService, private readonly coupons: CouponsService, private readonly approvals: ApprovalsService) {}
  @Get('bills') bills(@Shop() c: Ctx, @Query() q: BillQuery) { return this.svc.bills(c, q); }
  @Post('bills') addBill(@Shop() c: Ctx, @Body() d: BillDto) { return this.svc.createBill(c, d); }
  @Get('bills/:id') bill(@Shop() c: Ctx, @Id() id: string) { return this.svc.bill(c, id); }
  /** Gets the words a phone read from a photo. The photo itself is not needed here. */
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Post('bills/read') @HttpCode(200) read(@Shop() c: Ctx, @Body() d: ReadBillDto) { return this.reading.read(c, d.cells); }
  // Someone without the "bills" permission is told to ask for approval instead.
  @Put('bills/:id') editBill(@Shop() c: Ctx, @Id() id: string, @Body() d: BillDto) { return this.svc.editBill(c, id, d); }
  @Get('bills/:id/revisions') revisions(@Shop() c: Ctx, @Id() id: string) { return this.svc.revisions(c, id); }
  @Post('bills/:id/payments') pay(@Shop() c: Ctx, @Id() id: string, @Body() d: BillPaymentDto) { return this.svc.payBill(c, id, d); }
  @Post('bills/:id/cancel') cancel(@Shop() c: Ctx, @Id() id: string) { return this.svc.cancelBill(c, id); }
  @Get('bills/:id/pdf') async pdf(@Shop() c: Ctx, @Id() id: string, @Res({ passthrough: true }) res: Response) {
    const b = await this.svc.bill(c, id);
    return send(res, await this.paper(c, b), 'application/pdf', b.number);
  }
  @Get('bill-sample') @Can('shop') async sample(@Shop() c: Ctx, @Query() q: BillLookQuery, @Res({ passthrough: true }) res: Response) {
    return send(res, await this.paper(c, null, { ...(q.design && { billDesign: q.design }), ...(q.color && { billColor: q.color }), ...(q.signature && { billSignature: q.signature === 'true' }) }), 'application/pdf', 'Sample bill');
  }
  private async paper(c: Ctx, b: Row | null, look: Row = {}) {
    const shop: Row = { ...(await this.db.one(`SELECT * FROM khata.businesses WHERE id=$1`, [c.bid])), ...look };
    const logo = shop.logoFileId ? await this.core.file(c, shop.logoFileId).catch(() => null) : null;
    return billPdf(shop, b ?? sampleBill(shop), logo && ['image/jpeg', 'image/png'].includes(logo.mime) ? logo.data : undefined);
  }

  @Get('coupons') @Can('shop') listCoupons(@Shop() c: Ctx) { return this.coupons.list(c); }
  @Post('coupons') @Can('shop') addCoupon(@Shop() c: Ctx, @Body() d: CouponDto) { return this.coupons.save(c, d); }
  @Put('coupons/:id') @Can('shop') saveCoupon(@Shop() c: Ctx, @Id() id: string, @Body() d: CouponDto) { return this.coupons.save(c, d, id); }
  @Post('coupons/check') @HttpCode(200) checkCoupon(@Shop() c: Ctx, @Body() d: CouponCheckDto) { return this.coupons.check(c, d); }

  @Get('approvals') listApprovals(@Shop() c: Ctx) { return this.approvals.list(c); }
  @Post('approvals') ask(@Shop() c: Ctx, @Body() d: ApprovalDto) { return this.approvals.ask(c, d); }
  @Post('approvals/:id/approve') @HttpCode(200) @Can('approve') approve(@Shop() c: Ctx, @Id() id: string, @Body() d: DecisionDto) { return this.approvals.approve(c, id, d.note); }
  @Post('approvals/:id/reject') @HttpCode(200) @Can('approve') reject(@Shop() c: Ctx, @Id() id: string, @Body() d: DecisionDto) { return this.approvals.reject(c, id, d.note); }
  @Post('approvals/:id/withdraw') @HttpCode(200) withdraw(@Shop() c: Ctx, @Id() id: string) { return this.approvals.withdraw(c, id); }

  @Get('drafts') drafts(@Shop() c: Ctx) { return this.svc.drafts(c); }
  @Post('drafts') addDraft(@Shop() c: Ctx, @Body() d: DraftDto) { return this.svc.saveDraft(c, d); }
  @Get('drafts/:id') draft(@Shop() c: Ctx, @Id() id: string) { return this.svc.draft(c, id); }
  @Put('drafts/:id') saveDraft(@Shop() c: Ctx, @Id() id: string, @Body() d: DraftDto) { return this.svc.saveDraft(c, d, id); }
  @Delete('drafts/:id') @HttpCode(204) removeDraft(@Shop() c: Ctx, @Id() id: string) { return this.svc.removeDraft(c, id); }

  @Get('purchase-orders') @Can('orders') pos(@Shop() c: Ctx) { return this.orders.purchaseOrders(c); }
  @Post('purchase-orders') @Can('orders') addPo(@Shop() c: Ctx, @Body() d: PurchaseOrderDto) { return this.orders.createPurchaseOrder(c, d); }
  @Get('purchase-orders/reorder') @Can('orders') reorder(@Shop() c: Ctx) { return this.orders.reorder(c); }
  @Get('purchase-orders/:id') @Can('orders') po(@Shop() c: Ctx, @Id() id: string) { return this.orders.purchaseOrder(c, id); }
  @Post('purchase-orders/:id/receive') @Can('orders') receive(@Shop() c: Ctx, @Id() id: string, @Body() d: ReceiveDto) { return this.orders.receive(c, id, d); }
  @Post('purchase-orders/:id/cancel') @Can('orders') cancelPo(@Shop() c: Ctx, @Id() id: string) { return this.orders.cancelPurchaseOrder(c, id); }
  @Get('purchase-orders/:id/pdf') @Can('orders') async poPdf(@Shop() c: Ctx, @Id() id: string, @Res({ passthrough: true }) res: Response) {
    const o = await this.orders.purchaseOrder(c, id);
    const lines = o.lines.map((l: Row) => ({ ...l, discountPaise: 0, ...taxLine({ ...(l as { qtyMilli: number; pricePaise: number; gstBps: number }), discountPaise: 0, taxInclusive: false }, false) }));
    const sum = (k: string) => lines.reduce((s: number, l: Row) => s + l[k], 0);
    const exact = sum('totalPaise');
    return send(res, await this.paper(c, { ...o, title: 'Purchase order', type: 'PURCHASE', billDate: o.orderDate, dueDate: o.expectedDate, lines, paidPaise: 0, taxablePaise: sum('taxablePaise'), cgstPaise: sum('cgstPaise'), sgstPaise: sum('sgstPaise'), igstPaise: 0, roundOffPaise: o.totalPaise - exact }), 'application/pdf', o.number);
  }

  @Get('store') @Can('orders') store(@Shop() c: Ctx) { return this.orders.store(c); }
  @Put('store') @Can('shop') saveStore(@Shop() c: Ctx, @Body() d: StoreDto) { return this.orders.saveStore(c, d); }
  @Get('orders') @Can('orders') list(@Shop() c: Ctx) { return this.orders.orders(c); }
  @Patch('orders/:id') @Can('orders') setOrder(@Shop() c: Ctx, @Id() id: string, @Body() d: OrderStatusDto) { return this.orders.setOrder(c, id, d.status); }
  @Post('orders/:id/bill') @Can('orders') billOrder(@Shop() c: Ctx, @Id() id: string, @Body() d: StoreBillDto) { return this.orders.billOrder(c, id, d); }
}

@ApiTags('plan') @ApiBearerAuth() @ShopRoute() @Controller('businesses/:bid/plan')
class PlanController {
  constructor(private readonly svc: PlansService) {}
  @Get() @Can('shop') view(@Shop() c: Ctx) { return this.svc.view(c); }
  @Post('checkout') @Can('owner') checkout(@Shop() c: Ctx, @Body() d: PlanDto) { return this.svc.checkout(c, d.plan); }
}

@ApiTags('staff') @ApiBearerAuth() @ShopRoute() @Can('staff') @Controller('businesses/:bid/staff')
class StaffController {
  constructor(private readonly svc: StaffService) {}
  @Get() list(@Shop() c: Ctx, @Query() q: RangeQuery) { return this.svc.list(c, q.to); }
  @Post() create(@Shop() c: Ctx, @Body() d: EmployeeDto) { return this.svc.create(c, d); }
  @Post('attendance') @HttpCode(200) mark(@Shop() c: Ctx, @Body() d: AttendanceDto) { return this.svc.mark(c, d); }
  @Delete('payments/:id') @HttpCode(204) voidPay(@Shop() c: Ctx, @Id() id: string) { return this.svc.voidPay(c, id); }
  @Get(':id') get(@Shop() c: Ctx, @Id() id: string, @Query() q: RangeQuery) { return this.svc.get(c, id, q.to?.slice(0, 7)); }
  @Get(':id/slip') async slip(@Shop() c: Ctx, @Id() id: string, @Query('month') month: string, @Res({ passthrough: true }) res: Response) {
    const s = await this.svc.slip(c, id, aDay(`${month}-01`).slice(0, 7));
    return send(res, await slipPdf(s), 'application/pdf', `Salary slip ${s.name} ${month}`);
  }
  @Patch(':id') patch(@Shop() c: Ctx, @Id() id: string, @Body() d: EmployeePatch) { return this.svc.patch(c, id, d); }
  @Delete(':id') @HttpCode(204) archive(@Shop() c: Ctx, @Id() id: string) { return this.svc.archive(c, id); }
  @Post(':id/payments') pay(@Shop() c: Ctx, @Id() id: string, @Body() d: StaffPayDto) { return this.svc.pay(c, id, d); }
}

@ApiTags('support') @ApiBearerAuth() @ShopRoute() @Controller('businesses/:bid/tickets')
class TicketsController {
  constructor(private readonly svc: SupportService) {}
  @Get() list(@Shop() c: Ctx) { return this.svc.tickets(c); }
  @Post() open(@Shop() c: Ctx, @Body() d: TicketDto) { return this.svc.open(c, d); }
  @Get(':id') one(@Shop() c: Ctx, @Id() id: string) { return this.svc.ticket(c, id); }
  @Post(':id/messages') write(@Shop() c: Ctx, @Id() id: string, @Body() d: TicketMessageDto) { return this.svc.write(c, id, d); }
  @Post(':id/close') @HttpCode(200) close(@Shop() c: Ctx, @Id() id: string) { return this.svc.close(c, id); }
}
/** Askus's own people answering tickets, across shops. */
@ApiTags('support') @ApiBearerAuth() @UseGuards(SignedInGuard, SupportGuard) @Controller('support/tickets')
class SupportController {
  constructor(private readonly svc: SupportService) {}
  @Get() list(@Query('status') status?: string) { return this.svc.all(status); }
  @Get(':id') one(@Id() id: string) { return this.svc.one(id); }
  @Post(':id/messages') answer(@CurrentUser() u: AuthUser, @Id() id: string, @Body() d: TicketMessageDto) { return this.svc.answer(u, id, d.text); }
  @Post(':id/close') @HttpCode(200) close(@Id() id: string) { return this.svc.finish(id); }
  @Get(':id/files/:file') async file(@Id() id: string, @Param('file', ParseUUIDPipe) file: string, @Res({ passthrough: true }) res: Response) { return photo(res, await this.svc.file(id, file), 'private'); }
}

/** Askus Khata: shops, their khata, bills, stock and staff, in the `khata` schema. Every address starts with /api/khata. */
@Module({
  controllers: [KhataLoginController, ShopsController, PublicController, WebhooksController, CustomersController, StockController, BillingController, PlanController, StaffController, TicketsController, SupportController, ...EXTRA_CONTROLLERS, KhataController],
  providers: [Db, Queue, Storage, KhataLogin, JwtAuthGuard, SignedInGuard, ShopGuard, ShopScope, PlansService, CoreService, StockService, CouponsService, BillsService, BillReadingService, OrdersService, ApprovalsService, CustomersService, StaffService, ReportsService, MessagingService, PushService, SupportService, SupportGuard, JobsService, UpcomingService, ShiftsService, RatingsService, GatewayService, KeysService, KeyGuard, BackupService],
})
export class KhataModule implements OnModuleInit {
  constructor(private readonly ds: DataSource) {}
  async onModuleInit() {
    if (process.env.NODE_ENV === 'production') {
      if ((process.env.KHATA_DATA_KEY?.trim() ?? '').length < 32) new Logger('Khata').warn('KHATA_DATA_KEY is not set, so shops cannot save payment keys or make a backup. Make one with: openssl rand -base64 48');
      return;
    }
    // A developer's other tables are made from the entities, which Khata does not have: it is written in SQL. Live servers run all of them before each deploy.
    await this.ds.runMigrations();
  }
}
