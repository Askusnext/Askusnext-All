import { Body, Controller, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsNumber, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';
import { AccessGuard, AuthUser, CurrentUser, JwtAuthGuard, Permissions, Roles } from '../common/access';
import { Role } from '../common/roles';
import { PaymentsService } from './payments.service';

class CreateOrderDto {
  @IsUUID()
  ticketId: string;
}

class LinkDto extends CreateOrderDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(1)
  @Max(10_000_000)
  amount: number;
}

class SetLinkDto extends LinkDto {
  @IsString()
  @MaxLength(500)
  url: string;
}

class VerifyOrderDto extends CreateOrderDto {
  @IsString()
  orderId: string;
}

@ApiTags('solutions-payments')
@ApiBearerAuth()
@Controller('payments')
@UseGuards(JwtAuthGuard, AccessGuard)
@Roles(Role.Employee, Role.Agent)
@Permissions('payments')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Post('create-order')
  createOrder(@Body() dto: CreateOrderDto, @CurrentUser() user: AuthUser) {
    return this.payments.createOrder(dto.ticketId, user);
  }

  // What the customer is asked to pay, and where, is set by staff.
  @Roles(Role.Employee)
  @Post('link')
  createLink(@Body() dto: LinkDto, @CurrentUser() user: AuthUser) {
    return this.payments.createLink(dto.ticketId, dto.amount, user);
  }

  @Roles(Role.Employee)
  @Put('link')
  setLink(@Body() dto: SetLinkDto, @CurrentUser() user: AuthUser) {
    return this.payments.setLink(dto.ticketId, dto.amount, dto.url, user);
  }

  @Post('verify')
  verify(@Body() dto: VerifyOrderDto, @CurrentUser() user: AuthUser) {
    return this.payments.verify(dto.ticketId, dto.orderId, user);
  }
}
