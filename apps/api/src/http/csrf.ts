import type { RequestHandler, Response } from 'express';
import { randomToken, safeEqual } from '../lib/crypto';
import { AppError } from '../lib/errors';
import { COOKIE } from '../modules/auth/sessions';

// CSRF protection for every state-changing API request (BUILD_SPEC §4 Auth): an Origin check plus a
// double-submit token. GET /api/v1/auth/csrf sets a random `grovyn_csrf` cookie (readable by the page) and
// returns the same value; unsafe requests must echo it in the X-CSRF-Token header. A cross-site page can make
// the browser send the cookie but cannot read it to set the header.

export const CSRF_HEADER = 'x-csrf-token';
const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function issueCsrfCookie(res: Response, secure: boolean): string {
  const token = randomToken();
  res.cookie(COOKIE.CSRF, token, { httpOnly: false, secure, sameSite: 'lax', path: '/', maxAge: 24 * 60 * 60_000 });
  return token;
}

export function csrfProtection(allowedOrigins: ReadonlySet<string>): RequestHandler {
  return (req, _res, next) => {
    if (!UNSAFE.has(req.method)) return next();
    const origin = req.headers.origin;
    // Browsers send Origin on cross-origin and same-origin POSTs; requests without it (server-to-server, tests)
    // still need the token.
    if (origin !== undefined && !allowedOrigins.has(origin)) return next(new AppError('CSRF_FAILED'));
    const header = req.headers[CSRF_HEADER];
    const cookie = (req.cookies as Record<string, string> | undefined)?.[COOKIE.CSRF];
    if (typeof header !== 'string' || !cookie || header.length < 20 || !safeEqual(header, cookie))
      return next(new AppError('CSRF_FAILED'));
    next();
  };
}
