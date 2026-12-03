import type { RequestHandler } from 'express';
import { AppError } from '../lib/errors.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF guard for cookie auth. Browsers always send `Origin` on cross-origin POST/PUT/PATCH/DELETE,
 * so a state-changing request whose Origin isn't the web app is a forged one: reject it before it
 * reaches a route. CORS alone doesn't stop this, it only hides the response from the attacker.
 *
 * Requests with no Origin header pass: they come from non-browser clients (curl, tests, server to
 * server), which can't ride on a victim's cookies anyway.
 */
export function originCheck(allowedOrigins: readonly string[]): RequestHandler {
  const allowed = new Set(allowedOrigins);
  return (req, _res, next) => {
    const origin = req.headers.origin;
    if (SAFE_METHODS.has(req.method) || origin === undefined || allowed.has(origin)) return next();
    next(new AppError(403, 'Origin not allowed', 'FORBIDDEN_ORIGIN'));
  };
}
