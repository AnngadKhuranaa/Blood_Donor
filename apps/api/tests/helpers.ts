import type { Response } from 'supertest';
import { prisma } from '../src/lib/prisma.js';

export const validDonor = {
  name: 'Asha Verma',
  email: 'asha@example.com',
  phone: '+91 98765 43210',
  password: 'correct-horse-battery',
  role: 'DONOR' as const,
};

export async function createHospital() {
  return prisma.hospital.create({
    data: {
      name: 'Civil Hospital Ambala',
      address: 'Ambala Cantt',
      city: 'Ambala',
      phone: '0171-0000000',
      licenseNumber: `LIC-${Date.now()}`,
      verificationStatus: 'VERIFIED',
    },
  });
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
