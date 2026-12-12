import {
  BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Headers, Param, ParseUUIDPipe, Patch, Post, Put, Query, Res, UploadedFile, UseGuards, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import type { Response } from 'express';
import { promises as fs } from 'fs';
import { diskStorage } from 'multer';
import { tmpdir } from 'os';
import { randomUUID } from 'crypto';
import { AccessGuard, AuthUser, CurrentUser, JwtAuthGuard, Roles } from '../common/access';
import { Role } from '../common/roles';
import { MAX_VIDEO_BYTES } from './documents.files';
import { DocumentsService } from './documents.service';
import type { StoredRead } from './documents.storage';

class CreateFolderDto {
  @IsString() @MinLength(1) @MaxLength(120) name: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() parentId?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(500) description?: string | null;
}

class UpdateFolderDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(120) name?: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() parentId?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(500) description?: string | null;
}

/** Sent as multipart fields next to the file, so everything arrives as text. */
class UploadDto {
  @IsOptional() @IsString() @MaxLength(200) title?: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @ValidateIf((_, v) => v !== '') @IsUUID() folderId?: string;
}

class VideoUploadDto {
  @IsString() @MinLength(1) @MaxLength(255) fileName: string;
  @IsInt() @Min(1) sizeBytes: number;
}

class FinishVideoUploadDto extends UploadDto {
  @IsString() @MaxLength(1000) token: string;
  @IsString() @MinLength(1) @MaxLength(255) fileName: string;
}

class ReplaceFileDto {
  @IsOptional() @IsString() @MaxLength(500) changeNote?: string;
}

class CreateNoteDto {
  @IsString() @MinLength(1) @MaxLength(200) title: string;
  @IsString() @MaxLength(90_000) body: string;
  @IsOptional() @IsString() @MaxLength(1000) description?: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() folderId?: string | null;
}

class UpdateItemDto {
  @IsOptional() @IsString() @MinLength(1) @MaxLength(200) title?: string;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsString() @MaxLength(1000) description?: string | null;
  @IsOptional() @ValidateIf((_, v) => v !== null) @IsUUID() folderId?: string | null;
  @IsOptional() @IsString() @MaxLength(90_000) body?: string;
  @IsOptional() @IsString() @MaxLength(500) changeNote?: string;
}

// Uploads land in the system temp folder first; the service checks them, stores them, and the temp copy is removed.
const upload = FileInterceptor('file', {
  storage: diskStorage({ destination: tmpdir(), filename: (_req, _file, cb) => cb(null, `askus-doc-${randomUUID()}`) }),
  limits: { fileSize: MAX_VIDEO_BYTES, files: 1 },
});

const removeTemp = (file?: Express.Multer.File) => (file?.path ? fs.rm(file.path, { force: true }).catch(() => undefined) : undefined);

/** Headers that keep a file shown in the app from being cached or saved by the browser as a download. */
function sendFile(res: Response, read: StoredRead, mime: string, disposition: string, status = 200, extra: Record<string, string> = {}) {
  res.status(status);
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Length', String(read.end - read.start + 1));
  res.setHeader('Content-Disposition', disposition);
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
  read.stream.on('error', () => res.destroy());
  read.stream.pipe(res);
}

const safeName = (name: string) => name.replace(/[^\w.\- ]/g, '_');

/**
 * Staff Documents library. Every route needs a staff login (Employee, Admin or Super Admin); Agents and Customers
 * are refused by the guard, and the service checks the same rules again. Delete and download are Admin-only.
 */
@ApiTags('documents')
@ApiBearerAuth()
@Controller('documents')
export class DocumentsController {
  constructor(private readonly docs: DocumentsService) {}

  // The video player cannot send a login header, so this one route checks its signed token instead (see streamToken).
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  @Get('items/:id/stream')
  async stream(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('t') token: string,
    @Headers('range') range: string | undefined,
    @Headers('sec-fetch-dest') dest: string | undefined,
    @Res() res: Response,
  ) {
    const { manager } = this.docs.verifyStreamToken(id, token);
    // Employees may only watch inside the app: the browser marks a <video> request as "video". Opening or saving the
    // link directly (a page load or a download) is refused.
    if (!manager && dest !== 'video') throw new ForbiddenException('Videos can only be watched inside the Askus app.');
    const r = await this.docs.videoRange(id, range);
    if ('unsatisfiable' in r) {
      res.status(416).setHeader('Content-Range', `bytes */${r.size}`);
      res.end();
      return;
    }
    sendFile(res, r.file, r.item.mimeType ?? 'video/mp4', 'inline', r.partial ? 206 : 200, {
      'Accept-Ranges': 'bytes',
      ...(r.partial ? { 'Content-Range': `bytes ${r.file.start}-${r.file.end}/${r.size}` } : {}),
    });
  }
}

@ApiTags('documents')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, AccessGuard)
// Role.Employee also lets Admin through (AccessGuard treats Admin as holding Employee) and Super Admin passes everything.
@Roles(Role.Employee)
@Controller('documents')
export class DocumentsStaffController {
  constructor(private readonly docs: DocumentsService) {}

  @Get('browse')
  browse(@CurrentUser() u: AuthUser, @Query('folderId') folderId?: string) {
    if (folderId && !/^[0-9a-f-]{36}$/i.test(folderId)) throw new BadRequestException('Invalid folder.');
    return this.docs.browse(u, folderId || undefined);
  }

  @Get('search')
  search(@CurrentUser() u: AuthUser, @Query('q') q = '', @Query('kind') kind?: string) {
    return this.docs.search(u, q, kind);
  }

  @Post('folders')
  createFolder(@CurrentUser() u: AuthUser, @Body() dto: CreateFolderDto) {
    return this.docs.createFolder(u, dto);
  }

  @Patch('folders/:id')
  updateFolder(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateFolderDto) {
    return this.docs.updateFolder(u, id, dto);
  }

  @Roles(Role.Admin)
  @Delete('folders/:id')
  deleteFolder(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.docs.deleteFolder(u, id);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('items/upload')
  @UseInterceptors(upload)
  async uploadItem(@CurrentUser() u: AuthUser, @Body() dto: UploadDto, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Choose a file to upload.');
    try {
      return await this.docs.createFromUpload(u, dto, file);
    } finally {
      await removeTemp(file);
    }
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('items/upload-url')
  uploadUrl(@CurrentUser() u: AuthUser, @Body() dto: VideoUploadDto) {
    return this.docs.startVideoUpload(u, dto.fileName, dto.sizeBytes);
  }

  @Post('items/upload-complete')
  uploadComplete(@CurrentUser() u: AuthUser, @Body() dto: FinishVideoUploadDto) {
    return this.docs.finishVideoUpload(u, dto);
  }

  @Post('items/note')
  createNote(@CurrentUser() u: AuthUser, @Body() dto: CreateNoteDto) {
    return this.docs.createNote(u, dto);
  }

  @Get('items/:id')
  getItem(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.docs.getItem(u, id);
  }

  @Patch('items/:id')
  updateItem(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateItemDto) {
    return this.docs.updateItem(u, id, dto);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Put('items/:id/file')
  @UseInterceptors(upload)
  async replaceFile(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReplaceFileDto, @UploadedFile() file?: Express.Multer.File) {
    if (!file) throw new BadRequestException('Choose a file to upload.');
    try {
      return await this.docs.replaceFile(u, id, file, dto.changeNote);
    } finally {
      await removeTemp(file);
    }
  }

  @Get('items/:id/preview')
  preview(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.docs.preview(u, id);
  }

  /** The PDF for the in-app viewer; shown inline and never cached. */
  @Get('items/:id/content')
  async content(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response) {
    const { file } = await this.docs.pdfContent(u, id);
    sendFile(res, file, 'application/pdf', 'inline');
  }

  @Post('items/:id/stream-token')
  streamToken(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.docs.streamToken(u, id);
  }

  @Roles(Role.Admin)
  @Get('items/:id/download')
  async download(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Res() res: Response, @Query('versionId') versionId?: string) {
    if (versionId && !/^[0-9a-f-]{36}$/i.test(versionId)) throw new BadRequestException('Invalid version.');
    const { fileName, mime, file } = await this.docs.download(u, id, versionId);
    sendFile(res, file, mime, `attachment; filename="${safeName(fileName)}"`);
  }

  @Roles(Role.Admin)
  @Delete('items/:id')
  deleteItem(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.docs.deleteItem(u, id);
  }
}
