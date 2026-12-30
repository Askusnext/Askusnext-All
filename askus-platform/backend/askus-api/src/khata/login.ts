import {
  BadRequestException, Body, CanActivate, Controller, Delete, ExecutionContext, ForbiddenException, Get, Headers, HttpCode, HttpException, Injectable, Logger, NotFoundException, Param, ParseUUIDPipe, Patch, Post,
  ServiceUnavailableException, UnauthorizedException, UseGuards, createParamDecorator,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, Length, Matches, ValidateNested } from 'class-validator';
import { createHash, createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'crypto';
import type { Request } from 'express';
import { EntityManager } from 'typeorm';
import { NotificationService } from '../notification/notification.service';
import { Db } from './common/db';
import { isLive, webUrl } from './common/settings';
import { IsMobile, Trim, normalizeMobile } from './common/util';

/**
 * Shopkeepers sign in here with only a code on their mobile, and stay signed in for 30 days. They are the same people and the
 * same `identity` tables as the rest of Askus, so staff who are signed in to Askus can open Khata with the login they have.
 *
 * It never works the other way. Staff pages ask for an email code and end after 12 hours, so nothing made here may open them:
 * - codes are kept under `khata:<mobile>`, so /auth/verify-otp does not know them;
 * - access tokens are signed with a key of their own, so every other guard and live connection refuses them;
 * - refresh tokens have a fingerprint of their own, so /auth/refresh does not know them.
 */
const ACCESS_TTL = 15 * 60;
const SESSION_DAYS = 30;
const KHATA = 'khata';
const codesFor = (mobile: string) => `${KHATA}:${mobile}`;
const fingerprint = (token: string) => createHash('sha256').update(`${KHATA}:${token}`).digest('hex');
const khataKey = (config: ConfigService) => createHmac('sha256', config.getOrThrow<string>('JWT_SECRET')).update('khata login').digest('hex');

/** `sid` is the login on this device. It stays the same while its tokens are renewed. */
export interface AuthUser { id: string; name: string; sid?: string }
export type AuthedRequest = Request & { user: AuthUser };
export const CurrentUser = createParamDecorator((_: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest<AuthedRequest>().user);

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwt: JwtService, private readonly config: ConfigService) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<AuthedRequest>();
    const [scheme, token] = (req.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException();
    const read = (secret: string) => this.jwt.verifyAsync<{ sub: string; name?: string; sid?: string }>(token, { secret, algorithms: ['HS256'] });
    try {
      const p = await read(khataKey(this.config)).catch(() => read(this.config.getOrThrow<string>('JWT_SECRET')));
      if (!p.sid) throw new Error('Not a login');
      req.user = { id: p.sub, name: p.name ?? 'User', sid: p.sid };
      return true;
    } catch {
      throw new UnauthorizedException();
    }
  }
}

/** For routes outside a shop: also refuses a device that was logged out in the last minutes. Shop routes check this together with the membership. */
@Injectable()
export class SignedInGuard extends JwtAuthGuard {
  constructor(jwt: JwtService, config: ConfigService, private readonly db: Db) { super(jwt, config); }
  async canActivate(ctx: ExecutionContext) {
    await super.canActivate(ctx);
    const { id, sid } = ctx.switchToHttp().getRequest<AuthedRequest>().user;
    if (!sid || !(await this.db.one(`SELECT 1 AS ok FROM identity.sessions s JOIN identity.users u ON u.id=s.user_id WHERE s.family_id=$1 AND s.user_id=$2 AND s.revoked_at IS NULL AND u.is_active LIMIT 1`, [sid, id]))) throw new UnauthorizedException();
    return true;
  }
}

class RequestOtpDto {
  @IsMobile() mobile: string;
  @IsOptional() @IsIn(['sms', 'whatsapp']) channel?: 'sms' | 'whatsapp';
}
class VerifyOtpDto {
  @IsMobile() mobile: string;
  @Matches(/^\d{6}$/, { message: 'Enter the 6-digit code' }) code: string;
}
class RefreshDto { @IsString() @Length(20, 200) refreshToken: string }
class PushKeysDto {
  @Matches(/^[\w-]{80,100}$/) p256dh: string;
  @Matches(/^[\w-]{16,40}$/) auth: string;
}
class PushDto {
  @IsIn(['APP', 'WEB']) kind: 'APP' | 'WEB';
  /** The phone's Firebase token, or the address the browser gave. */
  @IsString() @Length(20, 1000) token: string;
  @IsOptional() @ValidateNested() @Type(() => PushKeysDto) keys?: PushKeysDto;
}
class PushTokenDto { @IsString() @Length(20, 1000) token: string }
/** We post to the address a browser gives us, so only the real push services of the browser makers are accepted. */
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com|push\.apple\.com)$/;
function isPushService(address: string) {
  try {
    const u = new URL(address);
    return (u.protocol === 'https:' && !u.port && !u.username && PUSH_HOSTS.test(u.hostname)) || (process.env.NODE_ENV === 'test' && u.hostname === '127.0.0.1');
  } catch { return false; }
}
class ProfileDto { @Trim() @IsString() @Length(1, 120) fullName: string }

/** "Chrome on Windows" from the long string a browser sends. Other Askus logins do not keep it. */
export function deviceName(agent?: string | null) {
  if (!agent) return 'Askus website';
  if (agent.startsWith('AskusKhata')) return `Askus Khata app${/\((.+)\)/.exec(agent)?.[1] ? ` on ${/\((.+)\)/.exec(agent)![1]}` : ''}`;
  const pick = (list: [RegExp, string][]) => list.find(([r]) => r.test(agent))?.[1];
  const app = pick([[/Edg/, 'Edge'], [/OPR|Opera/, 'Opera'], [/SamsungBrowser/, 'Samsung Internet'], [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']]);
  const os = pick([[/Android/, 'Android'], [/iPhone|iPad/, 'iPhone or iPad'], [/Windows/, 'Windows'], [/Mac OS/, 'Mac'], [/Linux|CrOS/, 'Linux']]);
  return app && os ? `${app} on ${os}` : app ?? os ?? 'Unknown device';
}

@Injectable()
export class KhataLogin {
  private readonly logger = new Logger('Khata login');
  constructor(private readonly db: Db, private readonly jwt: JwtService, private readonly config: ConfigService, private readonly messages: NotificationService) {}

  private env(k: string) { return this.config.get<string>(k)?.trim() || undefined; }
  private get dummy() {
    const c = this.env('DUMMY_OTP_CODE');
    return !isLive() && c && /^\d{6}$/.test(c) ? c : undefined;
  }
  whatsappReady() { return this.messages.whatsappConfigured(); }
  smsReady() { return !!(this.env('MSG91_AUTH_KEY') && this.env('MSG91_TEMPLATE_ID')); }
  /** `webUrl` lets the phone app share the same customer and shop links as the website. */
  options() { return { whatsapp: this.whatsappReady(), testCode: !!this.dummy, webUrl: webUrl(), pushKey: this.env('KHATA_VAPID_PUBLIC_KEY') ?? null }; }

  private hash(mobile: string, code: string) {
    return createHmac('sha256', this.config.getOrThrow<string>('OTP_SECRET')).update(`${mobile}:${code}`).digest('hex');
  }

  async requestOtp(mobile: string, channel: 'sms' | 'whatsapp' = 'sms') {
    if (!this.dummy && !this.smsReady() && !this.whatsappReady()) throw new ServiceUnavailableException('Login codes are not set up on this server yet');
    const code = this.dummy ?? String(randomInt(100000, 1000000));
    await this.db.tx(async (m) => {
      // One at a time for a number, so requests sent together are still counted one by one.
      await this.db.q(`SELECT pg_advisory_xact_lock(hashtext($1))`, [mobile], m);
      if (!this.dummy) await this.mayCode(mobile, m);
      await this.db.insert('identity.otp_codes', { identifier: codesFor(mobile), codeHash: this.hash(mobile, code), expiresAt: new Date(Date.now() + 5 * 60_000) }, m);
    });
    if (this.dummy) return { sent: true, channel };

    const order = channel === 'whatsapp' ? (['whatsapp', 'sms'] as const) : (['sms', 'whatsapp'] as const);
    for (const c of order) {
      const ready = c === 'sms' ? this.smsReady() : this.whatsappReady();
      if (ready && (await this.messages.send({ channel: c, to: mobile, message: `Your Askus Khata code is ${code}. It is valid for 5 minutes.`, otp: code }))) return { sent: true, channel: c };
    }
    throw new ServiceUnavailableException('The code could not be sent. Try again in a minute.');
  }

  /** Every code costs money and gives five guesses, so both a number and the whole server have a limit. */
  private async mayCode(mobile: string, m: EntityManager) {
    const n = (await this.db.one(`SELECT count(*) AS day_count, count(*) FILTER (WHERE created_at > now() - interval '10 minutes') AS recent_count, COALESCE(bool_or(created_at > now() - interval '30 seconds'), false) AS too_soon
      FROM identity.otp_codes WHERE identifier=$1 AND created_at > now() - interval '1 day'`, [codesFor(mobile)], m))!;
    if (n.tooSoon) throw new HttpException('A code was just sent. Wait 30 seconds before asking for another.', 429);
    if (n.recentCount >= 5) throw new HttpException('Too many codes for this number. Try again in 10 minutes.', 429);
    if (n.dayCount >= 10) throw new HttpException('Too many codes for this number today. Try again tomorrow.', 429);
    const all = (await this.db.one(`SELECT count(*) AS hour_count FROM identity.otp_codes WHERE identifier LIKE 'khata:%' AND created_at > now() - interval '1 hour'`, [], m))!;
    if (all.hourCount >= Number(this.env('KHATA_OTP_HOURLY_LIMIT') ?? 500)) {
      this.logger.error('The hourly limit for login codes was reached. If these are real customers, raise KHATA_OTP_HOURLY_LIMIT.');
      throw new ServiceUnavailableException('Too many people are asking for codes right now. Try again in a few minutes.');
    }
  }

  async verifyOtp(mobile: string, code: string, agent?: string) {
    // Counting the attempt and reading the hash is one statement, so parallel guesses cannot exceed the limit.
    const otp = await this.db.one<{ id: string; codeHash: string }>(
      `UPDATE identity.otp_codes SET attempts=attempts+1 WHERE id=(
         SELECT id FROM identity.otp_codes WHERE identifier=$1 ORDER BY created_at DESC LIMIT 1)
       AND NOT consumed AND expires_at > now() AND attempts < 5 RETURNING id, code_hash`, [codesFor(mobile)]);
    if (!otp || !timingSafeEqual(Buffer.from(otp.codeHash), Buffer.from(this.hash(mobile, code)))) throw new UnauthorizedException('That code is wrong or has expired');
    const used = await this.db.one(`UPDATE identity.otp_codes SET consumed=true WHERE id=$1 AND NOT consumed RETURNING id`, [otp.id]);
    if (!used) throw new UnauthorizedException('That code is wrong or has expired');

    const user = (await this.db.one(
      `INSERT INTO identity.users (mobile, mobile_verified_at) VALUES ($1, now())
       ON CONFLICT (mobile) DO UPDATE SET mobile_verified_at=COALESCE(identity.users.mobile_verified_at, now()) RETURNING *`, [mobile]))!;
    if (!user.isActive) throw new UnauthorizedException('This account is disabled');
    // Shops that already added this number to their team. Someone who comes in through Askus ERP joins them in CoreService.myShops.
    await this.db.q(`UPDATE khata.members SET user_id=$1 WHERE mobile=$2 AND user_id IS NULL`, [user.id, mobile]);
    return this.issue(user.id, user.fullName ?? mobile, randomUUID(), new Date(Date.now() + SESSION_DAYS * 86_400_000), agent);
  }

  private async issue(userId: string, name: string, familyId: string, expiresAt: Date, agent?: string, replaces?: string) {
    const refreshToken = randomBytes(48).toString('base64url');
    // One transaction, so the device never looks signed out between the old token and the new one.
    await this.db.tx(async (m) => {
      if (replaces) await this.db.q(`UPDATE identity.sessions SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL`, [replaces], m);
      await this.db.insert('identity.sessions', { userId, familyId, refreshHash: fingerprint(refreshToken), expiresAt, userAgent: agent?.slice(0, 300), app: KHATA }, m);
    });
    return { accessToken: await this.jwt.signAsync({ sub: userId, name, sid: familyId }, { secret: khataKey(this.config), algorithm: 'HS256', expiresIn: ACCESS_TTL }), refreshToken, expiresIn: ACCESS_TTL };
  }

  async refresh(token: string, agent?: string) {
    const s = await this.db.one(`SELECT * FROM identity.sessions WHERE refresh_hash=$1`, [fingerprint(token)]);
    if (!s || s.expiresAt < new Date()) throw new UnauthorizedException();
    if (s.revokedAt && Date.now() - s.revokedAt.getTime() > 30_000) {
      // An old token replayed later means it may be stolen. Within 30 seconds it is just two tabs refreshing together.
      await this.db.q(`UPDATE identity.sessions SET revoked_at=now() WHERE family_id=$1 AND revoked_at IS NULL`, [s.familyId]);
      throw new UnauthorizedException();
    }
    const live = await this.db.one(`SELECT 1 FROM identity.sessions WHERE family_id=$1 AND revoked_at IS NULL LIMIT 1`, [s.familyId]);
    if (!live) throw new UnauthorizedException(); // signed out
    const user = await this.db.one(`SELECT * FROM identity.users WHERE id=$1 AND is_active`, [s.userId]);
    if (!user) throw new UnauthorizedException();
    return this.issue(user.id, user.fullName ?? user.mobile, s.familyId, s.expiresAt, agent ?? s.userAgent, s.id);
  }

  async logout(token: string) {
    await this.db.q(`UPDATE identity.sessions SET revoked_at=now() WHERE revoked_at IS NULL AND family_id=(SELECT family_id FROM identity.sessions WHERE refresh_hash=$1)`, [fingerprint(token)]);
  }

  /** Devices signed in now, this one first. */
  async devices(u: AuthUser) {
    const rows = await this.db.q(`SELECT DISTINCT ON (s.family_id) s.family_id, s.user_agent, s.created_at AS last_used_at, (SELECT min(f.created_at) FROM identity.sessions f WHERE f.family_id=s.family_id) AS signed_in_at
      FROM identity.sessions s WHERE s.user_id=$1 AND s.revoked_at IS NULL AND s.expires_at > now() ORDER BY s.family_id, s.created_at DESC`, [u.id]);
    return rows.map((r) => ({ id: r.familyId, device: deviceName(r.userAgent), signedInAt: r.signedInAt, lastUsedAt: r.lastUsedAt, current: r.familyId === u.sid }))
      .sort((a, b) => Number(b.current) - Number(a.current) || +b.lastUsedAt - +a.lastUsedAt);
  }
  async endDevice(u: AuthUser, id: string) {
    const [r] = await this.db.q(`UPDATE identity.sessions SET revoked_at=now() WHERE user_id=$1 AND family_id=$2 AND revoked_at IS NULL RETURNING id`, [u.id, id]);
    if (!r) throw new NotFoundException('That device is already signed out');
  }
  async endOthers(u: AuthUser) {
    await this.db.q(`UPDATE identity.sessions SET revoked_at=now() WHERE user_id=$1 AND family_id IS DISTINCT FROM $2 AND revoked_at IS NULL`, [u.id, u.sid ?? null]);
  }

  /** `support` lets the website show the page where Askus staff answer tickets. */
  async me(id: string) {
    const u = await this.db.one(`SELECT id, mobile, full_name, roles<>'CUSTOMER' AS staff FROM identity.users WHERE id=$1`, [id]);
    return u && { ...u, support: this.isSupport(u.mobile) };
  }
  /** Numbers in KHATA_SUPPORT_MOBILES may answer support tickets. There is no way to add one from the website, on purpose. */
  isSupport(mobile?: string | null) { return !!mobile && this.supportMobiles().includes(mobile); }
  private supportMobiles() { return (this.env('KHATA_SUPPORT_MOBILES') ?? '').split(',').map((m) => normalizeMobile(m.trim())).filter((m): m is string => typeof m === 'string' && m.startsWith('+')); }
  async supportIds() { return (await this.db.q<{ id: string }>(`SELECT id FROM identity.users WHERE mobile=ANY($1)`, [this.supportMobiles()])).map((u) => u.id); }

  /** This phone or browser gets notifications while it stays signed in. A token always belongs to the last person who signed in on it. */
  async addPush(u: AuthUser, d: PushDto) {
    if (d.kind === 'WEB' && !(d.keys?.p256dh && d.keys.auth && isPushService(d.token))) throw new BadRequestException('This browser cannot get notifications');
    await this.db.q(`INSERT INTO identity.push_devices (user_id, family_id, kind, token, keys) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (token) DO UPDATE SET user_id=$1, family_id=$2, kind=$3, keys=$5`, [u.id, u.sid, d.kind, d.token, d.keys ?? null]);
    await this.db.q(`DELETE FROM identity.push_devices WHERE user_id=$1 AND id NOT IN (SELECT id FROM identity.push_devices WHERE user_id=$1 ORDER BY created_at DESC LIMIT 10)`, [u.id]);
  }
  async removePush(u: AuthUser, token: string) { await this.db.q(`DELETE FROM identity.push_devices WHERE user_id=$1 AND token=$2`, [u.id, token]); }

/** The name of someone who works for Askus belongs to the staff list, where only an Admin changes it. */
  async rename(id: string, name: string) {
    const u = await this.db.one(`UPDATE identity.users SET full_name=$2, updated_at=now() WHERE id=$1 AND roles='CUSTOMER' RETURNING id, mobile, full_name`, [id, name]);
    if (!u) throw new ForbiddenException('Your name comes from the Askus staff list. Ask an Admin to change it.');
    return u;
  }
}

@ApiTags('khata login')
@Controller('auth')
export class KhataLoginController {
  constructor(private readonly svc: KhataLogin) {}
  @Get('options') options() { return this.svc.options(); }
  @Throttle({ default: { limit: 10, ttl: 60_000 } }) @Post('request-otp') @HttpCode(200)
  request(@Body() d: RequestOtpDto) { return this.svc.requestOtp(d.mobile, d.channel); }
  @Throttle({ default: { limit: 15, ttl: 60_000 } }) @Post('verify-otp') @HttpCode(200)
  verify(@Body() d: VerifyOtpDto, @Headers('user-agent') agent?: string) { return this.svc.verifyOtp(d.mobile, d.code, agent); }
  @Post('refresh') @HttpCode(200) refresh(@Body() d: RefreshDto, @Headers('user-agent') agent?: string) { return this.svc.refresh(d.refreshToken, agent); }
  @Post('logout') @HttpCode(204) logout(@Body() d: RefreshDto) { return this.svc.logout(d.refreshToken); }
  @UseGuards(SignedInGuard) @Get('sessions') devices(@CurrentUser() u: AuthUser) { return this.svc.devices(u); }
  @UseGuards(SignedInGuard) @Post('sessions/end-others') @HttpCode(204) endOthers(@CurrentUser() u: AuthUser) { return this.svc.endOthers(u); }
  @UseGuards(SignedInGuard) @Delete('sessions/:id') @HttpCode(204) endDevice(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string) { return this.svc.endDevice(u, id); }
  @UseGuards(SignedInGuard) @Post('push') @HttpCode(204) addPush(@CurrentUser() u: AuthUser, @Body() d: PushDto) { return this.svc.addPush(u, d); }
  @UseGuards(SignedInGuard) @Post('push/remove') @HttpCode(204) removePush(@CurrentUser() u: AuthUser, @Body() d: PushTokenDto) { return this.svc.removePush(u, d.token); }
  @UseGuards(SignedInGuard) @Get('me') me(@CurrentUser() u: AuthUser) { return this.svc.me(u.id); }
  @UseGuards(SignedInGuard) @Patch('me') rename(@CurrentUser() u: AuthUser, @Body() d: ProfileDto) { return this.svc.rename(u.id, d.fullName); }
}
