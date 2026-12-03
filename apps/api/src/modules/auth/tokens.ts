import type { CookieOptions, Response } from 'express';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { env } from '../../config/env.js';
import type { AuthUser } from '../../types/express.js';

export const ACCESS_COOKIE = 'pulse_access';
export const REFRESH_COOKIE = 'pulse_refresh';
/** Refresh cookie is only sent to auth routes, not on every API call. */
const REFRESH_COOKIE_PATH = '/api/auth';

const ROLES = ['DONOR', 'HOSPITAL_STAFF', 'FAMILY', 'ADMIN'] as const;

const accessPayloadSchema = z.object({
  sub: z.string(),
  role: z.enum(ROLES),
  hospitalId: z.string().nullable(),
  typ: z.literal('access'),
});

const refreshPayloadSchema = z.object({
  sub: z.string(),
  ver: z.number().int(),
  typ: z.literal('refresh'),
});

export function signAccessToken(user: AuthUser): string {
  return jwt.sign(
    { role: user.role, hospitalId: user.hospitalId, typ: 'access' },
    env.JWT_ACCESS_SECRET,
    { subject: user.id, expiresIn: env.ACCESS_TOKEN_TTL, algorithm: 'HS256' },
  );
}

export function signRefreshToken(userId: string, tokenVersion: number): string {
  return jwt.sign({ ver: tokenVersion, typ: 'refresh' }, env.JWT_REFRESH_SECRET, {
    subject: userId,
    expiresIn: env.REFRESH_TOKEN_TTL,
    algorithm: 'HS256',
  });
}

/** Returns null for any invalid/expired/malformed token. */
export function verifyAccessToken(token: string): AuthUser | null {
  try {
    const p = accessPayloadSchema.parse(
      jwt.verify(token, env.JWT_ACCESS_SECRET, { algorithms: ['HS256'] }),
    );
    return { id: p.sub, role: p.role, hospitalId: p.hospitalId };
  } catch {
    return null;
  }
}

export function verifyRefreshToken(token: string): { userId: string; tokenVersion: number } | null {
  try {
    const p = refreshPayloadSchema.parse(
      jwt.verify(token, env.JWT_REFRESH_SECRET, { algorithms: ['HS256'] }),
    );
    return { userId: p.sub, tokenVersion: p.ver };
  } catch {
    return null;
  }
}

function baseCookie(): CookieOptions {
  if (env.COOKIE_SAMESITE === 'none') {
    // Web and API on unrelated domains: the cookie is third-party. Browsers drop SameSite=None
    // cookies that aren't Secure. Partitioned (CHIPS) keys the cookie to the web app's site, so
    // Chrome still sends it with third-party cookies blocked. CSRF protection, which 'lax' gave
    // for free, comes from the Origin check in middleware/originCheck.ts.
    return { httpOnly: true, secure: true, sameSite: 'none', partitioned: true };
  }
  return {
    httpOnly: true,
    secure: env.NODE_ENV === 'production',
    // 'lax' blocks cookies on cross-site POSTs (CSRF). Works when web and API are same-site.
    sameSite: 'lax',
  };
}

export function setAuthCookies(res: Response, accessToken: string, refreshToken: string): void {
  res.cookie(ACCESS_COOKIE, accessToken, {
    ...baseCookie(),
    path: '/',
    maxAge: env.ACCESS_TOKEN_TTL * 1000,
  });
  res.cookie(REFRESH_COOKIE, refreshToken, {
    ...baseCookie(),
    path: REFRESH_COOKIE_PATH,
    maxAge: env.REFRESH_TOKEN_TTL * 1000,
  });
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie(ACCESS_COOKIE, { ...baseCookie(), path: '/' });
  res.clearCookie(REFRESH_COOKIE, { ...baseCookie(), path: REFRESH_COOKIE_PATH });
}
