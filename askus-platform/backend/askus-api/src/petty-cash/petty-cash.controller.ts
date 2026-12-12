import {
  BadRequestException, Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Res, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import { IsIn, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, IsNotEmpty } from 'class-validator';
import type { Response } from 'express';
import { promises as fs } from 'fs';
import { diskStorage } from 'multer';
import { tmpdir } from 'os';
import { randomUUID } from 'crypto';
import { AccessGuard, AuthUser, CurrentUser, JwtAuthGuard, Roles } from '../common/access';
import { Role } from '../common/roles';
import { MAX_RECEIPT_BYTES } from './petty-cash.files';
import { PETTY_CASH_TYPES, type PettyCashType } from './petty-cash.entities';
import { PettyCashService } from './petty-cash.service';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

class CreateEntryDto {
  @Matches(DAY, { message: 'entryDate must be YYYY-MM-DD' }) entryDate: string;
  @IsIn(PETTY_CASH_TYPES as unknown as string[]) type: PettyCashType;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(10_000_000) amount: number;
  @IsString() @IsNotEmpty() @MaxLength(60) category: string;
  @IsUUID(undefined, { message: 'Select the employee.' }) employeeId: string;
  @IsOptional() @IsString() @MaxLength(120) party?: string;
  @IsOptional() @IsString() @MaxLength(2000) remarks?: string;
}

class UpdateEntryDto {
  @IsOptional() @Matches(DAY, { message: 'entryDate must be YYYY-MM-DD' }) entryDate?: string;
  @IsOptional() @IsIn(PETTY_CASH_TYPES as unknown as string[]) type?: PettyCashType;
  @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(10_000_000) amount?: number;
  @IsOptional() @IsString() @MaxLength(60) category?: string;
  @IsOptional() @IsUUID(undefined, { message: 'Select the employee.' }) employeeId?: string;
  @IsOptional() @IsString() @MaxLength(120) party?: string;
  @IsOptional() @IsString() @MaxLength(2000) remarks?: string;
  // Sent as the text "true" alongside multipart fields; compared as a string, not coerced to boolean.
  @IsOptional() @IsString() removeReceipt?: string;
}

// Receipts land in the system temp folder first; the service checks, stores and the temp copy is removed.
const upload = FileInterceptor('file', {
  storage: diskStorage({ destination: tmpdir(), filename: (_req, _file, cb) => cb(null, `askus-receipt-${randomUUID()}`) }),
  limits: { fileSize: MAX_RECEIPT_BYTES, files: 1 },
});

const removeTemp = (file?: Express.Multer.File) => (file?.path ? fs.rm(file.path, { force: true }).catch(() => undefined) : undefined);
const safeName = (name: string) => name.replace(/[^\w.\- ]/g, '_');

/**
 * Office petty cash ledger. Every route needs a staff login (Employee, Admin or Super Admin); Agents and Customers
 * are refused by the guard, and the service checks the same rules again.
 */
@ApiTags('petty-cash')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, AccessGuard)
// Role.Employee also lets Admin through (AccessGuard treats Admin as holding Employee) and Super Admin passes everything.
@Roles(Role.Employee)
@Controller('petty-cash')
export class PettyCashController {
  constructor(private readonly pettyCash: PettyCashService) {}

  @Get('staff')
  staff(@CurrentUser() u: AuthUser) {
    return this.pettyCash.staff(u);
  }

  @Get('entries')
  list(@CurrentUser() u: AuthUser, @Query('from') from?: string, @Query('to') to?: string, @Query('type') type?: string) {
    if (from && !DAY.test(from)) throw new BadRequestException('Invalid "from" date.');
    if (to && !DAY.test(to)) throw new BadRequestException('Invalid "to" date.');
    if (type && !(PETTY_CASH_TYPES as readonly string[]).includes(type)) throw new BadRequestException('Invalid type.');
    return this.pettyCash.list(u, from, to, type as PettyCashType | undefined);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('entries')
  @UseInterceptors(upload)
  async create(@CurrentUser() u: AuthUser, @Body() dto: CreateEntryDto, @UploadedFile() file?: Express.Multer.File) {
    try {
      return await this.pettyCash.create(u, dto, file ? { path: file.path, originalname: file.originalname, size: file.size } : undefined);
    } finally {
      await removeTemp(file);
    }
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Patch('entries/:id')
  @UseInterceptors(upload)
  async update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEntryDto, @UploadedFile() file?: Express.Multer.File) {
    try {
      const { removeReceipt, ...rest } = dto;
      return await this.pettyCash.update(u, id, rest, file ? { path: file.path, originalname: file.originalname, size: file.size } : undefined, removeReceipt === 'true');
    } finally {
      await removeTemp(file);
    }
  }

  @Delete('entries/:id')
  delete(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.pettyCash.delete(u, id);
  }

  @Get('entries/:id/receipt')
  async receipt(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const { stream, mime, fileName } = await this.pettyCash.receiptStream(u, id);
    res.status(200);
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Disposition', `inline; filename="${safeName(fileName)}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }
}
