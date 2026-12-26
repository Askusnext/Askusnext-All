import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsIn, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { AccessGuard, AuthUser, CurrentUser, JwtAuthGuard, Roles } from '../common/access';
import { Role } from '../common/roles';
import { CompanyPerformanceService } from './company-performance.service';

class ExpenseDto {
  @IsIn(['IN', 'OUT']) kind: 'IN' | 'OUT';
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Enter a valid date.' }) entryDate: string;
  @IsString() @MaxLength(40) category: string;
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(1_000_000_000) amount: number;
  @IsOptional() @IsString() @MaxLength(120) party?: string;
  @IsOptional() @IsString() @MaxLength(300) notes?: string;
}

/** The company's income, spending and best performers. Super Admin only, salaries included. */
@ApiTags('solutions-company-performance')
@ApiBearerAuth()
@Controller('company-performance')
@UseGuards(JwtAuthGuard, AccessGuard)
@Roles(Role.SuperAdmin)
export class CompanyPerformanceController {
  constructor(private readonly company: CompanyPerformanceService) {}

  @Get()
  report(@CurrentUser() user: AuthUser, @Query('month') month?: string) {
    return this.company.report(user, month);
  }

  @Post('entries')
  add(@CurrentUser() user: AuthUser, @Body() dto: ExpenseDto) {
    return this.company.add(user, dto);
  }

  @Put('entries/:id')
  change(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ExpenseDto) {
    return this.company.change(user, id, dto);
  }

  @Delete('entries/:id')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.company.remove(id);
  }
}
