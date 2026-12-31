import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, Param, ParseEnumPipe, ParseUUIDPipe, Patch, Post, Put, Query, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { Can, Ctx, Shop, ShopRoute } from './access';
import { BillRepeatsService } from './bill-repeats.service';
import { CardService } from './card.service';
import { XLSX, XML, send } from './common/send';
import { MAX_SHEET_MB } from './common/sheet';
import { CountsService } from './counts.service';
import { DeletedService } from './deleted.service';
import { BillRepeatDto, BillRepeatPatch, CardDto, CardPdfDto, CountDto, CountItemsQuery, CountLineDto, DueOnDto, ImportDto, MonthQuery, OldBillsQuery, RangeQuery, SearchQuery } from './dto';
import { GstReturnService } from './gst-return';
import { ImportingService } from './importing.service';
import { TallyService } from './tally';

const Id = () => Param('id', ParseUUIDPipe);

@ApiTags('deleted entries') @ApiBearerAuth() @ShopRoute() @Controller('businesses/:bid')
class DeletedController {
  constructor(private readonly svc: DeletedService) {}
  @Get('deleted/entries') @Can('entries') entries(@Shop() c: Ctx, @Query() q: SearchQuery) { return this.svc.entries(c, q); }
  @Post('deleted/entries/:id/restore') @HttpCode(200) @Can('entries') restoreEntry(@Shop() c: Ctx, @Id() id: string) { return this.svc.restoreEntry(c, id); }
  @Get('deleted/cash') @Can('money') cash(@Shop() c: Ctx, @Query() q: SearchQuery) { return this.svc.cash(c, q); }
  @Post('deleted/cash/:id/restore') @HttpCode(200) @Can('money') restoreCash(@Shop() c: Ctx, @Id() id: string) { return this.svc.restoreCash(c, id); }
  /** The words and the links that open the shop's own WhatsApp. Nothing is sent from here. */
  @Get('entries/:id/message') entryMessage(@Shop() c: Ctx, @Id() id: string) { return this.svc.entryMessage(c, id); }
  @Get('bills/:id/message') billMessage(@Shop() c: Ctx, @Id() id: string) { return this.svc.billMessage(c, id); }
}

@ApiTags('business card') @ApiBearerAuth() @ShopRoute() @Controller('businesses/:bid/card')
class CardController {
  constructor(private readonly svc: CardService) {}
  @Get() get(@Shop() c: Ctx) { return this.svc.get(c); }
  @Put() @Can('shop') save(@Shop() c: Ctx, @Body() d: CardDto) { return this.svc.save(c, d); }
  @Throttle({ default: { limit: 60, ttl: 60_000 } }) @Post('pdf') @HttpCode(200) async pdf(@Shop() c: Ctx, @Body() d: CardPdfDto, @Res({ passthrough: true }) res: Response) { return send(res, await this.svc.pdf(c, d), 'application/pdf', d.sheet ? 'Business cards' : 'Business card'); }
}

@ApiTags('stock counts') @ApiBearerAuth() @ShopRoute() @Can('items') @Controller('businesses/:bid/stock-counts')
class CountsController {
  constructor(private readonly svc: CountsService) {}
  @Get() list(@Shop() c: Ctx) { return this.svc.list(c); }
  @Post() start(@Shop() c: Ctx, @Body() d: CountDto) { return this.svc.start(c, d); }
  @Get(':id') get(@Shop() c: Ctx, @Id() id: string, @Query() q: CountItemsQuery) { return this.svc.get(c, id, q); }
  @Put(':id/items/:item') set(@Shop() c: Ctx, @Id() id: string, @Param('item', ParseUUIDPipe) item: string, @Body() d: CountLineDto) { return this.svc.set(c, id, item, d); }
  @Post(':id/finish') @HttpCode(200) finish(@Shop() c: Ctx, @Id() id: string) { return this.svc.finish(c, id); }
  @Post(':id/drop') @HttpCode(200) drop(@Shop() c: Ctx, @Id() id: string) { return this.svc.drop(c, id); }
}

@ApiTags('monthly bills') @ApiBearerAuth() @ShopRoute() @Can('bills') @Controller('businesses/:bid/monthly-bills')
class MonthlyBillsController {
  constructor(private readonly svc: BillRepeatsService) {}
  @Get() list(@Shop() c: Ctx) { return this.svc.list(c); }
  @Post() add(@Shop() c: Ctx, @Body() d: BillRepeatDto) { return this.svc.add(c, d); }
  @Patch(':id') change(@Shop() c: Ctx, @Id() id: string, @Body() d: BillRepeatPatch) { return this.svc.change(c, id, d); }
  @Delete(':id') end(@Shop() c: Ctx, @Id() id: string) { return this.svc.end(c, id); }
  @Post(':id/make') @HttpCode(200) make(@Shop() c: Ctx, @Id() id: string, @Body() d: DueOnDto) { return this.svc.make(c, id, d); }
  @Post(':id/skip') @HttpCode(200) skip(@Shop() c: Ctx, @Id() id: string, @Body() d: DueOnDto) { return this.svc.skip(c, id, d); }
}

@ApiTags('for the accountant') @ApiBearerAuth() @ShopRoute() @Can('reports') @Controller('businesses/:bid')
class AccountantController {
  constructor(private readonly gst: GstReturnService, private readonly tally: TallyService) {}
  @Get('gst-return') gstReturn(@Shop() c: Ctx, @Query() q: MonthQuery) { return this.gst.view(c, q.month); }
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Get('gst-return/file') async gstFile(@Shop() c: Ctx, @Query() q: MonthQuery, @Res({ passthrough: true }) res: Response) { return send(res, await this.gst.file(c, q.month), XLSX, `GSTR-1 ${q.month}`); }
  @Get('tally') tallyView(@Shop() c: Ctx, @Query() q: RangeQuery) { return this.tally.view(c, this.range(q)); }
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Get('tally/accounts') async tallyMasters(@Shop() c: Ctx, @Query() q: RangeQuery, @Res({ passthrough: true }) res: Response) { return send(res, await this.tally.masters(c, this.range(q)), XML, 'Tally 1 accounts'); }
  @Throttle({ default: { limit: 20, ttl: 60_000 } }) @Get('tally/entries') async tallyVouchers(@Shop() c: Ctx, @Query() q: RangeQuery, @Res({ passthrough: true }) res: Response) { return send(res, await this.tally.vouchers(c, this.range(q)), XML, 'Tally 2 entries'); }
  private range(q: RangeQuery) {
    const r = this.tally.range(q);
    if (r.from > r.to) throw new BadRequestException('The first day is after the last day');
    if (Date.parse(r.to) - Date.parse(r.from) > 366 * 86_400_000) throw new BadRequestException('Choose up to one year at a time');
    return r;
  }
}

enum Kind { items = 'items', bills = 'bills' }
const sheet = FileInterceptor('file', { limits: { fileSize: MAX_SHEET_MB * 1024 * 1024, files: 1, fields: 5 } });
@ApiTags('bringing things in') @ApiBearerAuth() @ShopRoute() @Controller('businesses/:bid')
class ImportingController {
  constructor(private readonly svc: ImportingService) {}
  /** Reads the file and says what it found. With `save` it also keeps it. */
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Post('import/:kind') @HttpCode(200) @UseInterceptors(sheet)
  run(@Shop() c: Ctx, @Param('kind', new ParseEnumPipe(Kind)) kind: Kind, @Body() d: ImportDto, @UploadedFile() f?: Express.Multer.File) {
    if (!c.can.includes(kind)) throw new ForbiddenException(kind === 'items' ? 'You cannot add items in this shop. Ask the owner.' : 'You cannot bring in bills in this shop. Ask the owner.');
    return this.svc.run(c, kind, f?.buffer, d);
  }
  @Get('old-bills') oldBills(@Shop() c: Ctx, @Query() q: OldBillsQuery) { return this.svc.oldBills(c, q); }
  @Delete('old-bills/loads/:id') @Can('bills') dropLoad(@Shop() c: Ctx, @Id() id: string) { return this.svc.dropLoad(c, id); }
}

export const MORE_CONTROLLERS = [DeletedController, CardController, CountsController, MonthlyBillsController, AccountantController, ImportingController];
export const MORE_SERVICES = [DeletedService, CardService, CountsService, BillRepeatsService, GstReturnService, TallyService, ImportingService];
