import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import type { Request } from 'express';
import { AccessGuard, AuthUser, CurrentUser, JwtAuthGuard, Roles } from '../common/access';
import { Role } from '../common/roles';
import { MAX_BODY, MAX_GROUP_MEMBERS } from './chat.access';
import { ChatService } from './chat.service';

/** This API's public address, used for the local fallback links when R2 is not configured. */
const apiBase = (req: Request) => process.env.PUBLIC_API_URL ?? `${req.protocol}://${req.get('host')}/api`;

class OpenDto {
  @IsIn(['direct', 'group']) kind: 'direct' | 'group';
  @IsOptional() @IsUUID() userId?: string;
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) title?: string;
  @IsOptional() @IsArray() @ArrayMaxSize(MAX_GROUP_MEMBERS) @IsUUID('all', { each: true }) memberIds?: string[];
}
class RenameDto { @IsString() @MinLength(1) @MaxLength(120) title: string }
class AddMembersDto { @IsArray() @ArrayMinSize(1) @ArrayMaxSize(MAX_GROUP_MEMBERS) @IsUUID('all', { each: true }) userIds: string[] }
class AttachmentDto {
  @IsString() @MaxLength(300) key: string;
  @IsString() @MinLength(1) @MaxLength(200) fileName: string;
  @IsInt() @Min(1) size: number;
  @IsString() @MaxLength(120) contentType: string;
}
class SendDto {
  @IsOptional() @IsString() @MaxLength(MAX_BODY) body?: string;
  @IsOptional() @ValidateNested() @Type(() => AttachmentDto) attachment?: AttachmentDto;
}
class EditDto { @IsString() @MaxLength(MAX_BODY) body: string }
class UploadUrlDto {
  @IsString() @MaxLength(120) contentType: string;
  @IsInt() @Min(1) size: number;
}
class HistoryQuery {
  @IsOptional() @IsISO8601() before?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}
class PeopleQuery { @IsOptional() @IsString() @MaxLength(80) q?: string }
class SearchQuery { @IsString() @MaxLength(80) q: string }

/**
 * Team chat for Askus staff: Super Admin, Admin and Employee. The role guard is the first door; the service checks
 * again against the database on every call (an Agent or Customer token is refused there too).
 */
@ApiTags('chat')
@ApiBearerAuth()
@Controller('chat')
@UseGuards(JwtAuthGuard, AccessGuard)
@Roles(Role.Employee)
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Get('people')
  people(@Query() q: PeopleQuery, @CurrentUser() user: AuthUser) {
    return this.chat.people(user, q.q);
  }

  @Get('ice-servers')
  async ice(@CurrentUser() user: AuthUser) {
    await this.chat.viewer(user);
    return this.chat.iceServers(user);
  }

  @Get('conversations')
  list(@CurrentUser() user: AuthUser) {
    return this.chat.list(user);
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('conversations')
  @HttpCode(200)
  open(@Body() dto: OpenDto, @CurrentUser() user: AuthUser) {
    if (dto.kind === 'direct') {
      if (!dto.userId) throw new BadRequestException('Pick a person.');
      return this.chat.openDirect(user, dto.userId);
    }
    return this.chat.createGroup(user, dto.title ?? '', dto.memberIds ?? []);
  }

  @Patch('conversations/:id')
  rename(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RenameDto, @CurrentUser() user: AuthUser) {
    return this.chat.rename(user, id, dto.title);
  }

  @Post('conversations/:id/members')
  @HttpCode(200)
  add(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddMembersDto, @CurrentUser() user: AuthUser) {
    return this.chat.addMembers(user, id, dto.userIds);
  }

  @Delete('conversations/:id/members/:userId')
  remove(@Param('id', ParseUUIDPipe) id: string, @Param('userId', ParseUUIDPipe) userId: string, @CurrentUser() user: AuthUser) {
    return this.chat.removeMember(user, id, userId);
  }

  @Get('conversations/:id/messages')
  history(@Param('id', ParseUUIDPipe) id: string, @Query() q: HistoryQuery, @CurrentUser() user: AuthUser) {
    return this.chat.history(user, id, q.before, q.limit);
  }

  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('conversations/:id/search')
  search(@Param('id', ParseUUIDPipe) id: string, @Query() q: SearchQuery, @CurrentUser() user: AuthUser) {
    return this.chat.search(user, id, q.q);
  }

  @Throttle({ default: { limit: 90, ttl: 60_000 } })
  @Post('conversations/:id/messages')
  @HttpCode(200)
  send(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SendDto, @CurrentUser() user: AuthUser) {
    return this.chat.send(user, id, dto);
  }

  @Post('conversations/:id/read')
  @HttpCode(200)
  read(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.chat.markRead(user, id);
  }

  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  @Post('conversations/:id/attachments/upload-url')
  @HttpCode(200)
  uploadUrl(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UploadUrlDto, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.chat.attachmentUploadUrl(user, id, dto, apiBase(req));
  }

  @Patch('messages/:id')
  editMessage(@Param('id', ParseUUIDPipe) id: string, @Body() dto: EditDto, @CurrentUser() user: AuthUser) {
    return this.chat.editMessage(user, id, dto.body);
  }

  @Delete('messages/:id')
  deleteMessage(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    return this.chat.deleteMessage(user, id);
  }

  @Get('messages/:id/attachment-url')
  attachmentUrl(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.chat.attachmentUrl(user, id, apiBase(req));
  }
}
