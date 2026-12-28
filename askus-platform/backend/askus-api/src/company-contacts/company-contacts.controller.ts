import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { AccessGuard, AuthUser, CurrentUser, JwtAuthGuard, Roles } from '../common/access';
import { Role } from '../common/roles';
import { CompanyContactDto } from './company-contacts.dto';
import { CompanyContactsService } from './company-contacts.service';

/** Whom to call at the insurers, banks and other companies we work with. Staff only; Admins delete. */
@ApiTags('company-contacts')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, AccessGuard)
@Roles(Role.Employee) // Admin counts as Employee and Super Admin passes everything (AccessGuard)
@Controller('company-contacts')
export class CompanyContactsController {
  constructor(private readonly contacts: CompanyContactsService) {}

  @Get()
  list(@CurrentUser() u: AuthUser) { return this.contacts.list(u); }

  @Post()
  create(@CurrentUser() u: AuthUser, @Body() dto: CompanyContactDto) { return this.contacts.create(u, dto); }

  @Put(':id')
  update(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CompanyContactDto) { return this.contacts.update(u, id, dto); }

  @Delete(':id')
  remove(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.contacts.remove(u, id); }
}
