import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { Request, Response } from 'express';
import { AccessGuard, AuthUser, CurrentUser, JwtAuthGuard, Roles } from '../common/access';
import { Role } from '../common/roles';
import { ProductOrdersService } from './product-orders.service';
import { webOrigin } from './quotation-link';

class OrderDto {
  @IsString() @MaxLength(40) planId: string;
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @Matches(/^[6-9]\d{9}$/, { message: 'Enter a 10-digit mobile number.' }) mobile: string;
  @IsEmail({}, { message: 'Enter a valid email address.' }) @MaxLength(120) email: string;
}

class RefundDto {
  @IsString() @MinLength(3) @MaxLength(220) note: string;
}

// PayU only calls back over https; behind the host's proxy the request itself looks like http.
const publicApi = (req: Request) => {
  const host = req.get('host') ?? '';
  return process.env.PUBLIC_API_URL ?? `${host.startsWith('localhost') ? 'http' : 'https'}://${host}/api`;
};

/** No sign-in: anyone may look at the plans and buy one. */
@ApiTags('solutions-public-products')
@Controller('public/products')
export class PublicProductsController {
  constructor(private readonly products: ProductOrdersService) {}

  @Get()
  plans() {
    return this.products.plans();
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('order')
  order(@Body() dto: OrderDto, @Req() req: Request) {
    return this.products.start(dto, publicApi(req));
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Header('Cache-Control', 'private, no-store')
  @Get('payment/:txnId')
  payment(@Param('txnId') txnId: string) {
    return this.products.status(txnId);
  }

  /** Where PayU posts the result; the buyer's browser comes with it and is sent back to the plans page. */
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('payu')
  async payu(@Body() body: Record<string, unknown>, @Res() res: Response) {
    const txnid = await this.products.payuResult(body ?? {});
    const web = webOrigin(process.env);
    if (web) return res.redirect(303, `${web}/plans?paid=${encodeURIComponent(txnid ?? String(body?.txnid ?? 'unknown'))}`);
    return res.status(200).json({ ok: true });
  }
}

/** Who has bought what: Admin and Super Admin only. */
@ApiTags('solutions-product-orders')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, AccessGuard)
@Roles(Role.Admin)
@Controller('product-orders')
export class ProductOrdersController {
  constructor(private readonly products: ProductOrdersService) {}

  @Get()
  list() {
    return this.products.list();
  }

  @Post(':id/refunded')
  refunded(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RefundDto, @CurrentUser() user: AuthUser) {
    return this.products.markRefunded(id, dto.note, user.name);
  }
}
