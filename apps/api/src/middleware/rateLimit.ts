import { rateLimit } from 'express-rate-limit';
import { AppError } from '../lib/errors.js';

/**
 * Per-IP limiter that reports through the central error handler.
 * Create it inside a router factory so every app instance (and every test) gets fresh counters.
 */
export function limiter(windowMs: number, limit: number) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(new AppError(429, 'Too many attempts, please try again later', 'RATE_LIMITED')),
  });
}
