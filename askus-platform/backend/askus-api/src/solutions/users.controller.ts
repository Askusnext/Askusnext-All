import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsArray, IsEmail, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { AccessGuard, AuthUser, CurrentUser, JwtAuthGuard, Permissions, Roles } from '../common/access';
import { PERMISSIONS, Role } from '../common/roles';
import { UsersService } from './users.service';

const STAFF_ROLES = ['Admin', 'Employee', 'Agent'] as const;
const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const MOBILE = /^(\+?\d{10,15})$/;
const PAN = /^[A-Za-z]{5}[0-9]{4}[A-Za-z]$/;

class CreateStaffDto {
  @IsString()
  @MaxLength(120)
  name: string;

  @IsEmail()
  email: string;

  @Matches(MOBILE, { message: 'A mobile number of 10-15 digits is required' })
  mobile: string;

  @IsIn(STAFF_ROLES)
  role: (typeof STAFF_ROLES)[number];

  @IsOptional()
  @IsIn(['FREELANCER', 'EXPERIENCED'])
  partnerCategory?: 'FREELANCER' | 'EXPERIENCED';

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(60)
  experienceYears?: number;

  // Object keys returned by POST /users/aadhaar-upload-url after each page was uploaded.
  @IsString()
  aadhaarKey: string;

  @IsString()
  aadhaarBackKey: string;

  @Matches(PAN, { message: 'Enter a valid PAN number (for example ABCDE1234F)' })
  panNumber: string;

  // Object keys returned by POST /users/pan-upload-url after each page was uploaded.
  @IsString()
  panKey: string;

  @IsString()
  panBackKey: string;

  @IsOptional()
  @IsArray()
  @IsIn(PERMISSIONS, { each: true })
  permissions?: string[];
}

class AadhaarUploadDto {
  @IsString()
  contentType: string;

  @IsInt()
  @Min(1)
  @Max(5 * 1024 * 1024)
  size: number;
}

class UpdatePanDto {
  @IsOptional()
  @Matches(PAN, { message: 'Enter a valid PAN number (for example ABCDE1234F)' })
  panNumber?: string;

  @IsOptional()
  @IsString()
  panKey?: string;

  @IsOptional()
  @IsString()
  panBackKey?: string;
}

class PermissionsDto {
  @IsArray()
  @IsIn(PERMISSIONS, { each: true })
  permissions: string[];
}

class AccessRequestDto {
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'First name must be at least 3 characters' })
  @MaxLength(60)
  firstName: string;

  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter your last name' })
  @MaxLength(60)
  lastName: string;

  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @Matches(MOBILE, { message: 'mobile must be 10-15 digits' })
  mobile?: string;

  @IsOptional()
  @IsString()
  aadhaarKey?: string;
}

class ReviewDto {
  @IsOptional()
  @IsIn(STAFF_ROLES)
  role?: (typeof STAFF_ROLES)[number];

  @IsOptional()
  @IsArray()
  @IsIn(PERMISSIONS, { each: true })
  permissions?: string[];

  /** For an Askus Partner: a freelancer has no target, an experienced partner has one. */
  @IsOptional()
  @IsIn(['FREELANCER', 'EXPERIENCED'])
  partnerCategory?: 'FREELANCER' | 'EXPERIENCED';

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(60)
  experienceYears?: number;
}

class UpdateStaffDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'First name must be at least 3 characters' })
  @MaxLength(60)
  firstName?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1, { message: 'Enter the last name' })
  @MaxLength(60)
  lastName?: string;

  // null clears it
  @IsOptional()
  @IsInt()
  @Min(18, { message: 'Age must be between 18 and 100' })
  @Max(100, { message: 'Age must be between 18 and 100' })
  age?: number | null;

  @IsOptional()
  @IsEmail()
  email?: string;

  // Object keys returned by POST /users/aadhaar-upload-url, when a page is replaced.
  @IsOptional()
  @IsString()
  aadhaarKey?: string;

  @IsOptional()
  @IsString()
  aadhaarBackKey?: string;

  @IsOptional()
  @Matches(MOBILE, { message: 'mobile must be 10-15 digits' })
  mobile?: string;

  @IsOptional()
  @IsIn(STAFF_ROLES)
  role?: (typeof STAFF_ROLES)[number];

  @IsOptional()
  @IsIn(['FREELANCER', 'EXPERIENCED'])
  partnerCategory?: 'FREELANCER' | 'EXPERIENCED';

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(60)
  experienceYears?: number;
}

// Super Admin passes every guard. Admin may manage Employees and Agents; the service blocks anything
// else (creating or editing Admins is Super Admin only).
@ApiTags('solutions-users')
@ApiBearerAuth()
@Controller('users')
@UseGuards(JwtAuthGuard, AccessGuard)
@Roles(Role.Admin)
export class UsersController {
  constructor(private readonly users: UsersService) {}

  // Any signed-in user (staff or customer) can read their own profile.
  @Roles()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.users.findById(user.id);
  }

  @Roles(Role.Employee)
  @Permissions('users')
  @Get()
  findStaff(@CurrentUser() actor: AuthUser) {
    return this.users.findStaff(actor);
  }

  @Roles(Role.SuperAdmin)
  @Get('pending')
  pending() {
    return this.users.findPending();
  }

  // Any signed-in user can ask for staff access; an Admin or Super Admin reviews it.
  @Roles()
  @Post('access-request/aadhaar-upload-url')
  accessAadhaarUploadUrl(@Body() dto: AadhaarUploadDto) {
    return this.users.aadhaarUploadUrl(dto);
  }

  @Roles()
  @Post('access-request')
  requestAccess(@CurrentUser() actor: AuthUser, @Body() dto: AccessRequestDto) {
    return this.users.requestAccess(actor, dto);
  }

  @Post(':id/approve')
  approve(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewDto) {
    return this.users.review(actor, id, true, dto);
  }

  @Post(':id/reject')
  reject(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.users.review(actor, id, false);
  }

  @Post('aadhaar-upload-url')
  aadhaarUploadUrl(@Body() dto: AadhaarUploadDto) {
    return this.users.aadhaarUploadUrl(dto);
  }

  @Get(':id/aadhaar')
  aadhaar(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.users.aadhaarDownloadUrl(actor, id);
  }

  @Post('pan-upload-url')
  panUploadUrl(@Body() dto: AadhaarUploadDto) {
    return this.users.panUploadUrl(dto);
  }

  @Get(':id/pan')
  pan(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.users.panDetails(actor, id);
  }

  @Put(':id/pan')
  updatePan(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdatePanDto) {
    return this.users.updatePan(actor, id, dto);
  }

  @Delete(':id/pan')
  deletePan(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.users.deletePan(actor, id);
  }

  @Post()
  create(@CurrentUser() actor: AuthUser, @Body() dto: CreateStaffDto) {
    return this.users.create(actor, dto);
  }

  @Put(':id')
  update(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateStaffDto) {
    return this.users.update(actor, id, dto);
  }

  @Put(':id/permissions')
  setPermissions(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PermissionsDto) {
    return this.users.setPermissions(actor, id, dto.permissions);
  }

  @Delete(':id')
  deactivate(@CurrentUser() actor: AuthUser, @Param('id', ParseUUIDPipe) id: string) {
    return this.users.deactivate(actor, id);
  }
}
