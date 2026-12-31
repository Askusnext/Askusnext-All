import { Body, Controller, Get, Param, ParseUUIDPipe, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { AccessGuard, AuthUser, CurrentUser, JwtAuthGuard, Permissions, Roles } from '../common/access';
import { Role } from '../common/roles';
import { PendingWorkService } from './pending-work.service';

class DoneDto { @IsBoolean() done: boolean }

/** Each person's own pending work; an Askus Partner's holds only their own customers. */
@ApiTags('solutions-pending-work')
@ApiBearerAuth()
@Controller('pending-work')
@UseGuards(JwtAuthGuard, AccessGuard)
@Roles(Role.Employee, Role.Agent)
@Permissions('tickets')
export class PendingWorkController {
  constructor(private readonly pending: PendingWorkService) {}

  @Get()
  mine(@CurrentUser() user: AuthUser) {
    return this.pending.mine(user);
  }

  @Put('follow-ups/:id')
  followUp(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DoneDto) {
    return this.pending.setFollowUp(user, id, dto.done);
  }
}
