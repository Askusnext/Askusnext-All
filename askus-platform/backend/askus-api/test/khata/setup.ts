import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { config } from 'dotenv';
import { join } from 'path';
import { Client } from 'pg';

/** The whole Askus API starts for each file, on an empty database. That alone can take a minute on a busy computer. */
jest.setTimeout(180_000);

config({ path: join(__dirname, '..', '..', '.env') });
const ADMIN = process.env.DATABASE_URL ?? 'postgres://askus:askus@localhost:5432/askus';
/** Whatever a developer has in .env, a test never reaches the real services. */
const REAL = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY', 'R2_BUCKET', 'MSG91_AUTH_KEY', 'MSG91_TEMPLATE_ID', 'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_ID', 'WHATSAPP_OTP_TEMPLATE', 'WHATSAPP_BASE_URL', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RESEND_API_KEY'];

/** Starts the whole Askus API on a fresh database of its own, so spec files can run side by side. */
export async function start(name: string, env: Record<string, string> = {}) {
  const db = `askus_khata_${name}_test`;
  const pg = new Client({ connectionString: ADMIN });
  await pg.connect();
  await pg.query(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
  await pg.query(`CREATE DATABASE ${db}`);
  await pg.end();
  const url = new URL(ADMIN);
  url.pathname = `/${db}`;
  for (const k of [...REAL, ...Object.keys(process.env).filter((k) => k.startsWith('KHATA_'))]) process.env[k] = '';
  Object.assign(process.env, { NODE_ENV: 'test', DATABASE_URL: url.toString(), DATABASE_SSL: 'false', JWT_SECRET: 'test', OTP_SECRET: 'test', DUMMY_OTP_CODE: '123456', DISABLE_RATE_LIMIT: 'true', CORS_ORIGINS: 'http://localhost:3005', KHATA_WEB_URL: 'http://web', KHATA_WORKER: 'off', BUSINESS_DEMO_SEED: 'false', ...env });
  const { ensureSchemas } = await import('../../src/common/ensure-schemas');
  await ensureSchemas(url.toString(), false);
  const { AppModule } = await import('../../src/app.module');
  const { setUpKhata } = await import('../../src/khata/http');
  const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = mod.createNestApplication<NestExpressApplication>();
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  setUpKhata(app);
  await app.listen(0);
  const root = `${await app.getUrl()}/api`.replace('[::1]', 'localhost');

  const send = async (address: string, method: string, body?: unknown, token?: string) => {
    const res = await fetch(address, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const buf = Buffer.from(await res.arrayBuffer());
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let json: any = null;
    try { json = JSON.parse(buf.toString()); } catch { /* file or empty */ }
    return { status: res.status, body: json, buf, type: res.headers.get('content-type') };
  };
  const http = (method: string, path: string, body?: unknown, token?: string) => send(`${root}/khata${path}`, method, body, token);
  /** A page of the rest of Askus. */
  const askus = (method: string, path: string, body?: unknown, token?: string) => send(root + path, method, body, token);
  /** One person, with the token of either login. */
  const as = (token: string) => {
    const call = (method: string, path: string, body?: unknown) => http(method, path, body, token);
    const shop = async (d: object) => {
      const s = (await call('POST', '/businesses', d)).body;
      return { id: s.id as string, call: (method: string, path: string, body?: unknown) => call(method, `/businesses/${s.id}${path}`, body) };
    };
    return { token, call, shop };
  };
  const login = async (mobile: string) => {
    await http('POST', '/auth/request-otp', { mobile });
    const r = await http('POST', '/auth/verify-otp', { mobile, code: '123456' });
    return { ...as(r.body.accessToken), refreshToken: r.body.refreshToken as string };
  };
  return { app, root, http, askus, as, login };
}
