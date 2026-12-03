import type { CookieOptions, Response } from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';

// vitest.config.ts leaves CORS_ORIGIN unset, so the allowed origin is the default.
const WEB = 'http://localhost:3001';
const EVIL = 'https://evil.example';

describe('CSRF origin check', () => {
  const app = createApp();

  it('rejects a state-changing request from a foreign origin', async () => {
    const res = await request(app).post('/api/auth/logout').set('Origin', EVIL);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN_ORIGIN');
  });

  it('lets the web app origin through', async () => {
    const res = await request(app).post('/api/auth/logout').set('Origin', WEB);
    expect(res.status).not.toBe(403);
  });

  it('lets requests without an Origin through (non-browser clients)', async () => {
    const res = await request(app).post('/api/auth/logout');
    expect(res.status).not.toBe(403);
  });

  it('does not block safe methods or CORS preflight', async () => {
    expect((await request(app).get('/api/health').set('Origin', EVIL)).status).toBe(200);
    const preflight = await request(app)
      .options('/api/auth/login')
      .set('Origin', EVIL)
      .set('Access-Control-Request-Method', 'POST');
    expect(preflight.status).not.toBe(403);
    // ...but CORS doesn't grant the foreign origin access.
    expect(preflight.headers['access-control-allow-origin']).toBeUndefined();
  });
});

/** Re-imports the auth cookie helpers with different env, returning the options each cookie got. */
async function cookieOptionsWith(envOverrides: Record<string, string>) {
  for (const [k, v] of Object.entries(envOverrides)) vi.stubEnv(k, v);
  vi.resetModules();
  const { setAuthCookies } = await import('../src/modules/auth/tokens.js');
  const calls: CookieOptions[] = [];
  const res = { cookie: (_name: string, _value: string, opts: CookieOptions) => calls.push(opts) };
  setAuthCookies(res as unknown as Response, 'access', 'refresh');
  return calls;
}

describe('auth cookie mode', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('defaults to SameSite=Lax, not Partitioned', async () => {
    const calls = await cookieOptionsWith({});
    expect(calls).toHaveLength(2);
    for (const opts of calls) {
      expect(opts).toMatchObject({ httpOnly: true, sameSite: 'lax' });
      expect(opts.partitioned).toBeUndefined();
    }
  });

  it('COOKIE_SAMESITE=none forces Secure and Partitioned', async () => {
    const calls = await cookieOptionsWith({ COOKIE_SAMESITE: 'none' });
    for (const opts of calls) {
      expect(opts).toMatchObject({ httpOnly: true, sameSite: 'none', secure: true, partitioned: true });
    }
  });

  it('parses CORS_ORIGIN as a trimmed, comma-separated list', async () => {
    vi.stubEnv('CORS_ORIGIN', 'https://pulse.vercel.app/, https://pulse.example.com');
    vi.resetModules();
    const { env } = await import('../src/config/env.js');
    expect(env.CORS_ORIGIN).toEqual(['https://pulse.vercel.app', 'https://pulse.example.com']);
  });
});
