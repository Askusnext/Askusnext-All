import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength, MinLength } from 'class-validator';
import { AccessGuard, type AuthUser, CurrentUser, JwtAuthGuard, Permissions, Roles } from '../common/access';
import { Role } from '../common/roles';
import { KBCategory } from './solutions.entities';
import { KbService } from './kb.service';

const CATEGORIES = ['O2Taxi', 'AlphaaInsurance', 'AlphaaLoans', 'General'];

class CreateArticleDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title: string;

  @IsOptional()
  @IsIn(CATEGORIES)
  category?: KBCategory;

  @IsString()
  @MinLength(1)
  body: string;

  @IsOptional()
  @IsBoolean()
  published?: boolean;
}

class UpdateArticleDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsIn(CATEGORIES)
  category?: KBCategory;

  @IsOptional()
  @IsString()
  body?: string;

  @IsOptional()
  @IsBoolean()
  published?: boolean;
}

@ApiTags('solutions-kb')
@Controller('kb')
export class KbController {
  constructor(private readonly kb: KbService) {}

  @Get()
  findPublished(@Query('category') category?: string, @Query('search') search?: string) {
    return this.kb.findPublished(category, search);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, AccessGuard)
  @Roles(Role.Employee)
  @Permissions('kb')
  @Get('admin/all')
  findAllAdmin() {
    return this.kb.findAllAdmin();
  }

  @Get(':slug')
  findBySlug(@Param('slug') slug: string) {
    return this.kb.findBySlug(slug);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, AccessGuard)
  @Roles(Role.Employee)
  @Permissions('kb')
  @Post()
  create(@Body() dto: CreateArticleDto, @CurrentUser() user: AuthUser) {
    return this.kb.create(user, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, AccessGuard)
  @Roles(Role.Employee)
  @Permissions('kb')
  @Put(':id')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateArticleDto, @CurrentUser() user: AuthUser) {
    return this.kb.update(user, id, dto);
  }

  @ApiBearerAuth()
  @UseGuards(JwtAuthGuard, AccessGuard)
  @Roles(Role.Employee)
  @Permissions('kb')
  @Delete(':id')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.kb.remove(user, id);
  }
}
