import type { RequestHandler } from 'express';
import type { Role } from '../generated/prisma/enums.js';
import { AppError } from '../lib/errors.js';
import { ACCESS_COOKIE, verifyAccessToken } from '../modules/auth/tokens.js';

/** 401 unless the request carries a valid access-token cookie. Sets req.user. */
export const requireAuth: RequestHandler = (req, _res, next) => {
  const token: unknown = req.cookies?.[ACCESS_COOKIE];
  const user = typeof token === 'string' ? verifyAccessToken(token) : null;
  if (!user) return next(AppError.unauthorized());
  req.user = user;
  next();
};

/** 403 unless req.user has one of the roles. Use after requireAuth. */
export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) return next(AppError.unauthorized());
    if (!roles.includes(req.user.role)) return next(AppError.forbidden('Insufficient role'));
    next();
  };
}
