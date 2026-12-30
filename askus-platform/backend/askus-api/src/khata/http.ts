import { ExecutionContext } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { json, type NextFunction, type Request, type Response } from 'express';
import { clientIp, tooMuch, visitor } from './common/settings';

const HOME = '/api/khata';
const isKhata = (req: Request) => `${req.originalUrl.toLowerCase()}/`.startsWith(`${HOME}/`);

/** What Khata needs before its routes run. It touches only addresses under /api/khata. Call it after CORS, so a browser can read its refusals too. */
export function setUpKhata(app: NestExpressApplication) {
  // A price list of 5,000 items is bigger than what the other apps send. Webhooks are checked against the exact bytes that came.
  const read = json({ limit: '1mb', verify: (req, _res, raw) => { if ((req as Request).originalUrl.includes('/webhooks/')) (req as Request & { rawBody?: Buffer }).rawBody = raw; } });
  // In a function of our own: Nest looks for one named jsonParser and would leave out the parser of all the other apps.
  app.use(HOME, (req: Request, res: Response, next: NextFunction) => {
    // Answers hold a shop's books, so nothing on the way may keep a copy. Photos say otherwise for themselves.
    res.set('Cache-Control', 'no-store');
    read(req, res, (problem?: unknown) => {
      if (problem) return next(problem);
      // The pages for buyers need no login, and the longest thing they send is an order of 100 lines.
      if (tooMuch(req.body, req.path.startsWith('/public/') ? 500 : undefined)) return void res.status(413).json({ statusCode: 413, message: 'That is too much to send at once' });
      next();
    });
  });
}

/** A shop with a few people at work asks for more in a minute than the other apps do. Theirs stay as they were. */
export const requestLimit = (ctx: ExecutionContext) => (isKhata(ctx.switchToHttp().getRequest<Request>()) ? 300 : 120);
export const requestFrom = (req: Record<string, unknown>) => (isKhata(req as unknown as Request) ? visitor(clientIp(req as unknown as Request)) : String(req.ip));
