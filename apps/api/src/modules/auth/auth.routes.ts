import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { RATE_LIMITS } from '../../config/rules.js';
import { AppError } from '../../lib/errors.js';
import { requireAuth } from '../../middleware/auth.js';
import { loginSchema, registerSchema } from './auth.schemas.js';
import * as auth from './auth.service.js';
import { REFRESH_COOKIE, clearAuthCookies, setAuthCookies } from './tokens.js';

function limiter(windowMs: number, limit: number) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (_req, _res, next) =>
      next(new AppError(429, 'Too many attempts, please try again later', 'RATE_LIMITED')),
  });
}

/** Built per app instance so each app (and each test) gets fresh rate-limit counters. */
export function createAuthRouter() {
  const router = Router();
  const loginLimiter = limiter(RATE_LIMITS.LOGIN.WINDOW_MS, RATE_LIMITS.LOGIN.MAX);
  const registerLimiter = limiter(RATE_LIMITS.REGISTER.WINDOW_MS, RATE_LIMITS.REGISTER.MAX);

  router.post('/register', registerLimiter, async (req, res) => {
    const input = registerSchema.parse(req.body);
    const session = await auth.register(input);
    setAuthCookies(res, session.accessToken, session.refreshToken);
    res.status(201).json({ user: session.user });
  });

  router.post('/login', loginLimiter, async (req, res) => {
    const input = loginSchema.parse(req.body);
    const session = await auth.login(input);
    setAuthCookies(res, session.accessToken, session.refreshToken);
    res.json({ user: session.user });
  });

  router.post('/refresh', async (req, res) => {
    try {
      const session = await auth.refresh(req.cookies?.[REFRESH_COOKIE]);
      setAuthCookies(res, session.accessToken, session.refreshToken);
      res.json({ user: session.user });
    } catch (err) {
      clearAuthCookies(res); // drop dead cookies so the client stops retrying
      throw err;
    }
  });

  router.post('/logout', async (req, res) => {
    await auth.logout(req.cookies?.[REFRESH_COOKIE]);
    clearAuthCookies(res);
    res.status(204).end();
  });

  router.get('/me', requireAuth, async (req, res) => {
    // requireAuth guarantees req.user
    const user = await auth.getMe(req.user!.id);
    res.json({ user });
  });

  return router;
}
