import bcrypt from 'bcryptjs';
import type { Express } from 'express';
import request, { type Response } from 'supertest';
import type { Role, VerificationStatus } from '../src/generated/prisma/enums.js';
import { setHospitalLocation, type LatLng } from '../src/lib/geo.js';
import { prisma } from '../src/lib/prisma.js';
import { ACCESS_COOKIE, signAccessToken } from '../src/modules/auth/tokens.js';

export const validDonor = {
  name: 'Asha Verma',
  email: 'asha@example.com',
  phone: '+91 98765 43210',
  password: 'correct-horse-battery',
  role: 'DONOR' as const,
};

let licenseSeq = 0;

export async function createHospital(
  opts: { name?: string; status?: VerificationStatus; location?: LatLng } = {},
) {
  const hospital = await prisma.hospital.create({
    data: {
      name: opts.name ?? 'Civil Hospital Ambala',
      address: 'Ambala Cantt',
      city: 'Ambala',
      phone: '0171-0000000',
      licenseNumber: `LIC-${Date.now()}-${++licenseSeq}`,
      verificationStatus: opts.status ?? 'VERIFIED',
    },
  });
  if (opts.location) await setHospitalLocation(hospital.id, opts.location);
  return hospital;
}

let userSeq = 0;

/** Creates a user directly in the DB (any role, incl. ADMIN) and returns a logged-in agent. */
export async function loginAs(app: Express, role: Role, opts: { hospitalId?: string } = {}) {
  const email = `${role.toLowerCase()}${++userSeq}@example.com`;
  const user = await prisma.user.create({
    data: {
      name: `Test ${role}`,
      email,
      phone: '+91 90000 00000',
      role,
      hospitalId: opts.hospitalId ?? null,
      passwordHash: await bcrypt.hash('password-123', 4),
    },
  });
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email, password: 'password-123' }).expect(200);
  return { agent, user };
}

/** Set-Cookie headers as an array (supertest types them loosely). */
export function setCookies(res: Response): string[] {
  const raw = res.headers['set-cookie'] as string | string[] | undefined;
  if (!raw) return [];
  return Array.isArray(raw) ? raw : [raw];
}

export function findCookie(res: Response, name: string): string | undefined {
  return setCookies(res).find((c) => c.startsWith(`${name}=`));
}

/**
 * Access cookie for a user without going through /login (fixture users have no real password,
 * and login is rate limited). Same signing code as production.
 */
export function authCookie(user: { id: string; role: Role; hospitalId?: string | null }): string {
  return `${ACCESS_COOKIE}=${signAccessToken({ id: user.id, role: user.role, hospitalId: user.hospitalId ?? null })}`;
}
