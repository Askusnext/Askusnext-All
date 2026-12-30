// Runs after the build. Writes into every page what it may load and run: our own files, the few scripts Next.js puts in the
// page itself (each named by its fingerprint), and our own API. A script that somebody manages to sneak in does not run.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import nextEnv from '@next/env';

nextEnv.loadEnvConfig(process.cwd());
const api = new URL(process.env.NEXT_PUBLIC_API_BASE_URL || 'http://localhost:4000/api');
if (api.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(api.hostname)) throw new Error('NEXT_PUBLIC_API_BASE_URL must start with https://');

// Built on Windows, Next.js puts the parts it loads ahead in folders (__next.app/khata/__PAGE__.txt) while the pages ask for
// __next.app.khata.__PAGE__.txt. Without this every link would first ask for a file that is not there.
for (const name of readdirSync('out', { recursive: true })) {
  const m = /^(.*?__next\.[^/]*)\/(.+\.txt)$/.exec(name.replaceAll('\\', '/'));
  if (m) renameSync(`out/${name}`, `out/${m[1]}.${m[2].replaceAll('/', '.')}`);
}

let pages = 0;
for (const name of readdirSync('out', { recursive: true })) {
  if (!name.endsWith('.html')) continue;
  const html = readFileSync(`out/${name}`, 'utf8');
  const own = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map((m) => `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'`);
  const rules = [
    "default-src 'none'", "base-uri 'none'", "form-action 'self'", "object-src 'none'",
    `script-src 'self' 'wasm-unsafe-eval' ${[...new Set(own)].join(' ')}`, "style-src 'self' 'unsafe-inline'", "font-src 'self'",
    `img-src 'self' data: blob: ${api.origin}`, `connect-src 'self' blob: ${api.origin}`, "worker-src 'self'", "manifest-src 'self'",
  ];
  const charset = /<meta charSet="utf-8"\s*\/?>/i.exec(html);
  if (!charset || html.slice(0, charset.index).includes('<script')) throw new Error(`${name}: found no place for the rules before the first script`);
  const at = charset.index + charset[0].length;
  writeFileSync(`out/${name}`, `${html.slice(0, at)}<meta http-equiv="Content-Security-Policy" content="${rules.join('; ')}"/>${html.slice(at)}`);
  pages++;
}
if (!pages) throw new Error('No pages found in out');
console.log(`Locked ${pages} pages`);
