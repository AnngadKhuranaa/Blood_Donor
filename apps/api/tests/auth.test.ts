import bcrypt from 'bcryptjs';
import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { RATE_LIMITS } from '../src/config/rules.js';
import { prisma } from '../src/lib/prisma.js';
import { requireAuth, requireRole } from '../src/middleware/auth.js';
import { errorHandler } from '../src/middleware/errorHandler.js';
import cookieParser from 'cookie-parser';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '../src/modules/auth/tokens.js';
import { createHospital, findCookie, validDonor } from './helpers.js';

/** "name=value; Path=/; HttpOnly" -> "name=value" */
const cookiePair = (setCookie: string | undefined) => setCookie?.split(';')[0] ?? '';

describe('POST /api/auth/register', () => {
  it('creates a donor, sets httpOnly auth cookies and never returns the password hash', async () => {
    const res = await request(createApp())
      .post('/api/auth/register')
      .send({ ...validDonor, email: '  Asha@Example.COM ' });

    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ email: 'asha@example.com', role: 'DONOR', hospitalId: null });
    expect(res.body.user).not.toHaveProperty('passwordHash');

    const access = findCookie(res, ACCESS_COOKIE);
    const refresh = findCookie(res, REFRESH_COOKIE);
    expect(access).toMatch(/HttpOnly/);
    expect(access).toMatch(/SameSite=Lax/);
    expect(refresh).toMatch(/HttpOnly/);
    expect(refresh).toMatch(/Path=\/api\/auth/);

    const stored = await prisma.user.findUniqueOrThrow({ where: { email: 'asha@example.com' } });
    expect(stored.passwordHash).not.toBe(validDonor.password);
    expect(await bcrypt.compare(validDonor.password, stored.passwordHash)).toBe(true);
  });

  it('rejects a duplicate email with 409', async () => {
    const app = createApp();
    await request(app).post('/api/auth/register').send(validDonor).expect(201);
    const res = await request(app).post('/api/auth/register').send(validDonor);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('CONFLICT');
  });

  it('does not allow self-registering as ADMIN', async () => {
    const res = await request(createApp())
      .post('/api/auth/register')
      .send({ ...validDonor, role: 'ADMIN' });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects invalid input (short password, bad email)', async () => {
    const res = await request(createApp())
      .post('/api/auth/register')
      .send({ ...validDonor, email: 'not-an-email', password: 'short' });
    expect(res.status).toBe(400);
    const paths = res.body.error.details.map((i: { path: string[] }) => i.path[0]);
    expect(paths).toEqual(expect.arrayContaining(['email', 'password']));
  });

  it(`rate limits after ${RATE_LIMITS.REGISTER.MAX} sign-ups from one IP`, async () => {
    const app = createApp();
    const signUp = (i: number) =>
      request(app)
        .post('/api/auth/register')
        .send({ ...validDonor, email: `user${i}@example.com` });

    for (let i = 0; i < RATE_LIMITS.REGISTER.MAX; i++) {
      expect((await signUp(i)).status).toBe(201);
    }
    const blocked = await signUp(RATE_LIMITS.REGISTER.MAX);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });

  describe('HOSPITAL_STAFF', () => {
    const staff = { ...validDonor, email: 'staff@example.com', role: 'HOSPITAL_STAFF' as const };

    it('links the user to an existing hospital', async () => {
      const hospital = await createHospital();
      const res = await request(createApp())
        .post('/api/auth/register')
        .send({ ...staff, hospitalId: hospital.id });
      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({ role: 'HOSPITAL_STAFF', hospitalId: hospital.id });
    });

    it('requires a hospitalId', async () => {
      const res = await request(createApp()).post('/api/auth/register').send(staff);
      expect(res.status).toBe(400);
    });

    it('rejects a hospitalId that does not exist', async () => {
      const res = await request(createApp())
        .post('/api/auth/register')
        .send({ ...staff, hospitalId: '00000000-0000-4000-8000-000000000000' });
      expect(res.status).toBe(400);
      expect(res.body.error.message).toBe('Hospital not found');
    });

    it('does not let other roles attach a hospitalId', async () => {
      const hospital = await createHospital();
      const res = await request(createApp())
        .post('/api/auth/register')
        .send({ ...validDonor, hospitalId: hospital.id });
      expect(res.status).toBe(400);
    });
  });
});

describe('POST /api/auth/login', () => {
  it('logs in with correct credentials and sets cookies', async () => {
    const app = createApp();
    await request(app).post('/api/auth/register').send(validDonor).expect(201);

    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: validDonor.email, password: validDonor.password });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(validDonor.email);
    expect(findCookie(res, ACCESS_COOKIE)).toBeDefined();
    expect(findCookie(res, REFRESH_COOKIE)).toBeDefined();
  });

  it('returns the same 401 for a wrong password and an unknown email', async () => {
    const app = createApp();
    await request(app).post('/api/auth/register').send(validDonor).expect(201);

    const wrongPw = await request(app)
      .post('/api/auth/login')
      .send({ email: validDonor.email, password: 'wrong-password' });
    const unknown = await request(app)
      .post('/api/auth/login')
      .send({ email: 'nobody@example.com', password: 'whatever-123' });

    expect(wrongPw.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrongPw.body).toEqual(unknown.body);
    expect(findCookie(wrongPw, ACCESS_COOKIE)).toBeUndefined();
  });

  it(`rate limits after ${RATE_LIMITS.LOGIN.MAX} attempts`, async () => {
    const app = createApp();
    const attempt = () =>
      request(app).post('/api/auth/login').send({ email: 'x@example.com', password: 'nope-nope' });

    for (let i = 0; i < RATE_LIMITS.LOGIN.MAX; i++) {
      expect((await attempt()).status).toBe(401);
    }
    const blocked = await attempt();
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });
});

describe('protected route: GET /api/auth/me', () => {
  it('returns 401 without a token', async () => {
    const res = await request(createApp()).get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('returns 401 for a tampered token', async () => {
    const app = createApp();
    const reg = await request(app).post('/api/auth/register').send(validDonor);
    const tampered = cookiePair(findCookie(reg, ACCESS_COOKIE)).slice(0, -3) + 'abc';
    const res = await request(app).get('/api/auth/me').set('Cookie', tampered);
    expect(res.status).toBe(401);
  });

  it('returns the current user with a valid cookie', async () => {
    const agent = request.agent(createApp());
    await agent.post('/api/auth/register').send(validDonor).expect(201);
    const res = await agent.get('/api/auth/me');
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email: validDonor.email, role: 'DONOR' });
    expect(res.body.user).not.toHaveProperty('passwordHash');
  });
});

describe('requireRole', () => {
  // Small app that mounts the real middleware on an admin-only route.
  function roleApp() {
    const app = express();
    app.use(cookieParser());
    app.get('/admin-only', requireAuth, requireRole('ADMIN'), (_req, res) => {
      res.json({ ok: true });
    });
    app.use(errorHandler);
    return app;
  }

  async function accessCookieFor(email: string, role: 'DONOR' | 'ADMIN') {
    await prisma.user.create({
      data: {
        name: role,
        email,
        phone: '+91 90000 00000',
        role,
        passwordHash: await bcrypt.hash('password-123', 4),
      },
    });
    const res = await request(createApp())
      .post('/api/auth/login')
      .send({ email, password: 'password-123' });
    return cookiePair(findCookie(res, ACCESS_COOKIE));
  }

  it('returns 403 for the wrong role', async () => {
    const cookie = await accessCookieFor('donor@example.com', 'DONOR');
    const res = await request(roleApp()).get('/admin-only').set('Cookie', cookie);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('allows the right role', async () => {
    const cookie = await accessCookieFor('admin@example.com', 'ADMIN');
    const res = await request(roleApp()).get('/admin-only').set('Cookie', cookie);
    expect(res.status).toBe(200);
  });

  it('returns 401 (not 403) when not logged in', async () => {
    const res = await request(roleApp()).get('/admin-only');
    expect(res.status).toBe(401);
  });
});

describe('refresh and logout', () => {
  it('refresh issues new cookies from a valid refresh token', async () => {
    const agent = request.agent(createApp());
    await agent.post('/api/auth/register').send(validDonor).expect(201);
    const res = await agent.post('/api/auth/refresh');
    expect(res.status).toBe(200);
    expect(findCookie(res, ACCESS_COOKIE)).toBeDefined();
    expect(findCookie(res, REFRESH_COOKIE)).toBeDefined();
  });

  it('refresh fails without a refresh token', async () => {
    const res = await request(createApp()).post('/api/auth/refresh');
    expect(res.status).toBe(401);
  });

  it('logout clears cookies and revokes the old refresh token', async () => {
    const app = createApp();
    const reg = await request(app).post('/api/auth/register').send(validDonor);
    const oldRefresh = cookiePair(findCookie(reg, REFRESH_COOKIE));

    const out = await request(app).post('/api/auth/logout').set('Cookie', oldRefresh);
    expect(out.status).toBe(204);
    // Cleared cookies come back with an expiry in the past.
    expect(findCookie(out, ACCESS_COOKIE)).toMatch(/Expires=Thu, 01 Jan 1970/);

    // Replaying the stolen/old refresh token no longer works.
    const replay = await request(app).post('/api/auth/refresh').set('Cookie', oldRefresh);
    expect(replay.status).toBe(401);
  });
});
