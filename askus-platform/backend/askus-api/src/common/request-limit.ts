import type { ExecutionContext } from '@nestjs/common';
import type { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { clientIp, visitor } from '../khata/common/settings';
import { isKhata } from '../khata/http';

/** Requests a minute to one route. One screen can load 16 lists, so somebody signed in may ask for more than a stranger. */
export const SIGNED_IN = 300;
export const STRANGER = 120;

/**
 * Who the rate limit counts. A signed-in person has a count of their own, so one busy colleague, or the whole office on one
 * connection, does not stop the others. Everybody else, and anyone signing in, counts by the address they come from.
 */
export function requestLimits(jwt: Pick<JwtService, 'verify'>) {
  const known = new WeakMap<Request, string | null>();
  const person = (req: Request): string | null => {
    const before = known.get(req);
    if (before !== undefined) return before;
    let id: string | null = null;
    // Login codes are always counted by address: holding an account must not buy more guesses.
    const signingIn = req.method === 'POST' && /^\/api\/auth\//i.test(req.originalUrl);
    const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    // Only a token this server signed counts, or made-up ones would each get a fresh count.
    if (token && !signingIn && !isKhata(req)) try { id = jwt.verify<{ sub?: string }>(token).sub ?? null; } catch { /* expired or made up: count the address */ }
    known.set(req, id);
    return id;
  };
  return {
    // A shop with a few people at work asks for as much as one person here, and Khata counts them by address.
    limit: (ctx: ExecutionContext) => { const req = ctx.switchToHttp().getRequest<Request>(); return isKhata(req) || person(req) ? SIGNED_IN : STRANGER; },
    tracker: (r: Record<string, unknown>) => { const req = r as unknown as Request, id = person(req); return id ? `person:${id}` : visitor(clientIp(req as never)); },
  };
}
