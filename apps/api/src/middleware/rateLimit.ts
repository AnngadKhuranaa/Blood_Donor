import { rateLimit } from 'express-rate-limit';
import { AppError } from '../lib/errors.js';

/**
 * Limiter that reports through the central error handler. Per IP by default; `perUser`
 * keys on req.user.id instead (mount after requireAuth).
 * Create it inside a router factory so every app instance (and every test) gets fresh counters.
 */
export function limiter(windowMs: number, limit: number, opts: { perUser?: boolean } = {}) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    ...(opts.perUser && {
      // requireAuth runs first, so req.user is set.
      keyGenerator: (req) => `user:${req.user!.id}`,
    }),
    handler: (_req, _res, next) =>
      next(new AppError(429, 'Too many attempts, please try again later', 'RATE_LIMITED')),
  });
}
