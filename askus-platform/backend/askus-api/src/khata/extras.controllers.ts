import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, RawBodyRequest, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiExcludeController, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Can, Ctx, Shop, ShopRoute } from './access';
import { ApiKeyDto, ClockDto, GatewayDto, LinkQuery, PageQuery, PartyRatingDto, PaymentLinkDto, PlanChangeDto, PlanPaidDto, PlanPaymentsDto, RangeQuery, RatingAnswerDto, RatingDto, RepeatDto, RepeatDueDto, SettleDto, ShiftDto, ShiftPlanDto, WorkTimesDto } from './dto';
import { GatewayService } from './gateway.service';
import { KeysService, OutsideController } from './outside';
import { RatingsService } from './ratings.service';
import { ShiftsService } from './shifts.service';
import { UpcomingService } from './upcoming.service';

const Id = () => Param('id', ParseUUIDPipe);

@ApiTags('upcoming') @ApiBearerAuth() @ShopRoute() @Can('money') @Controller('businesses/:bid/upcoming')
class UpcomingController {
  constructor(private readonly svc: UpcomingService) {}
  @Get() list(@Shop() c: Ctx) { return this.svc.list(c); }
  @Post('repeats') addRepeat(@Shop() c: Ctx, @Body() d: RepeatDto) { return this.svc.saveRepeat(c, d); }
  @Put('repeats/:id') saveRepeat(@Shop() c: Ctx, @Id() id: string, @Body() d: RepeatDto) { return this.svc.saveRepeat(c, d, id); }
  @Delete('repeats/:id') endRepeat(@Shop() c: Ctx, @Id() id: string) { return this.svc.endRepeat(c, id); }
  @Post('repeats/:id/add') @HttpCode(200) add(@Shop() c: Ctx, @Id() id: string, @Body() d: RepeatDueDto) { return this.svc.payRepeat(c, id, d, true); }
  @Post('repeats/:id/skip') @HttpCode(200) skip(@Shop() c: Ctx, @Id() id: string, @Body() d: RepeatDueDto) { return this.svc.payRepeat(c, id, d, false); }
  @Post('payments') plan(@Shop() c: Ctx, @Body() d: PlanPaymentsDto) { return this.svc.plan(c, d); }
  @Put('payments/:id') change(@Shop() c: Ctx, @Id() id: string, @Body() d: PlanChangeDto) { return this.svc.changePlan(c, id, d); }
  @Post('payments/:id/pay') @HttpCode(200) pay(@Shop() c: Ctx, @Id() id: string, @Body() d: PlanPaidDto) { return this.svc.payPlan(c, id, d); }
  @Delete('payments/:id') drop(@Shop() c: Ctx, @Id() id: string) { return this.svc.dropPlan(c, id); }
}

@ApiTags('staff') @ApiBearerAuth() @ShopRoute() @Can('staff') @Controller('businesses/:bid/shifts')
class ShiftsController {
  constructor(private readonly svc: ShiftsService) {}
  @Get() week(@Shop() c: Ctx, @Query() q: RangeQuery) { return this.svc.week(c, q.from); }
  @Post() add(@Shop() c: Ctx, @Body() d: ShiftDto) { return this.svc.save(c, d); }
  @Put('week') plan(@Shop() c: Ctx, @Query() q: RangeQuery, @Body() d: ShiftPlanDto) { return this.svc.plan(c, d, q.from); }
  @Post('clock') @HttpCode(200) clock(@Shop() c: Ctx, @Body() d: ClockDto) { return this.svc.clock(c, d); }
  @Put('times') times(@Shop() c: Ctx, @Query() q: RangeQuery, @Body() d: WorkTimesDto) { return this.svc.times(c, d, q.from); }
  @Put(':id') save(@Shop() c: Ctx, @Id() id: string, @Body() d: ShiftDto) { return this.svc.save(c, d, id); }
  @Delete(':id') remove(@Shop() c: Ctx, @Id() id: string) { return this.svc.remove(c, id); }
}

@ApiTags('ratings') @ApiBearerAuth() @ShopRoute() @Can('shop') @Controller('businesses/:bid/ratings')
class RatingsController {
  constructor(private readonly svc: RatingsService) {}
  @Get() list(@Shop() c: Ctx, @Query() q: PageQuery) { return this.svc.list(c, q.offset); }
  @Patch(':id') answer(@Shop() c: Ctx, @Id() id: string, @Body() d: RatingAnswerDto) { return this.svc.answer(c, id, d); }
}
/** Opened with the link of an order or a statement. */
@ApiTags('public') @Throttle({ default: { limit: 6, ttl: 60_000 } }) @Controller('public')
class PublicRatingsController {
  constructor(private readonly svc: RatingsService) {}
  @Post('orders/:token/rating') @HttpCode(200) order(@Param('token') t: string, @Body() d: RatingDto) { return this.svc.fromOrder(t, d); }
  @Post('statement/:token/rating') @HttpCode(200) statement(@Param('token') t: string, @Body() { pin, ...d }: PartyRatingDto) { return this.svc.fromStatement(t, d, pin); }
}

@ApiTags('payment links') @ApiBearerAuth() @ShopRoute() @Controller('businesses/:bid')
class PaymentLinksController {
  constructor(private readonly svc: GatewayService) {}
  @Get('gateway') view(@Shop() c: Ctx) { return this.svc.view(c); }
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Put('gateway') @Can('owner') save(@Shop() c: Ctx, @Body() d: GatewayDto) { return this.svc.save(c, d); }
  @Delete('gateway') @Can('owner') stop(@Shop() c: Ctx) { return this.svc.stop(c); }
  @Get('payment-links') links(@Shop() c: Ctx, @Query() q: LinkQuery) { return this.svc.links(c, q); }
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Post('payment-links') create(@Shop() c: Ctx, @Body() d: PaymentLinkDto) { return this.svc.create(c, d); }
  @Throttle({ default: { limit: 30, ttl: 60_000 } }) @Post('payment-links/:id/check') @HttpCode(200) check(@Shop() c: Ctx, @Id() id: string) { return this.svc.check(c, id); }
  @Post('payment-links/:id/cancel') @HttpCode(200) cancel(@Shop() c: Ctx, @Id() id: string) { return this.svc.cancel(c, id); }
  @Post('payment-links/:id/settle') @HttpCode(200) @Can('money') settle(@Shop() c: Ctx, @Id() id: string, @Body() d: SettleDto) { return this.svc.settle(c, id, d); }
}
/** Each shop has its own address and secret here. */
@ApiExcludeController() @Controller('webhooks/razorpay')
class ShopPaymentsController {
  constructor(private readonly svc: GatewayService) {}
  @Post(':token') @HttpCode(200) async paid(@Param('token') t: string, @Req() req: RawBodyRequest<Request>, @Headers('x-razorpay-signature') sig?: string) {
    await this.svc.hook(t, req.rawBody, sig, req.body);
    return { ok: true };
  }
}

@ApiTags('other software') @ApiBearerAuth() @ShopRoute() @Can('owner') @Controller('businesses/:bid/api-keys')
class KeysController {
  constructor(private readonly svc: KeysService) {}
  @Get() list(@Shop() c: Ctx) { return this.svc.list(c); }
  @Post() create(@Shop() c: Ctx, @Body() d: ApiKeyDto) { return this.svc.create(c, d); }
  @Delete(':id') revoke(@Shop() c: Ctx, @Id() id: string) { return this.svc.revoke(c, id); }
}

export const EXTRA_CONTROLLERS = [UpcomingController, ShiftsController, RatingsController, PublicRatingsController, PaymentLinksController, ShopPaymentsController, KeysController, OutsideController];
