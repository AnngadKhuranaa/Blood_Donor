import type { BloodGroup } from '../../src/config/rules.js';
import { toDbBloodGroup } from '../../src/domain/compatibility.js';
import type { RequestStatus, Sex, Urgency } from '../../src/generated/prisma/enums.js';
import { setDonorLocation, type LatLng } from '../../src/lib/geo.js';
import { prisma } from '../../src/lib/prisma.js';

/** Seed-style fixtures for matching tests: places donors at known distances from a hospital. */

export const AMBALA: LatLng = { lat: 30.3782, lng: 76.7767 };

/** Length of one degree of latitude near 30°N. Moving due north changes only latitude. */
const KM_PER_DEG_LAT = 110.85;

export const kmNorth = (origin: LatLng, km: number): LatLng => ({
  lat: origin.lat + km / KM_PER_DEG_LAT,
  lng: origin.lng,
});

export const yearsAgo = (years: number, now: Date) =>
  new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), 1));

export const daysAgo = (days: number, now: Date) => new Date(now.getTime() - days * 86_400_000);

let seq = 0;

export interface DonorFixture {
  name?: string;
  group?: BloodGroup;
  sex?: Sex;
  /** Distance due north of `origin`; null = no location set. */
  km?: number | null;
  origin?: LatLng;
  dateOfBirth?: Date;
  weightKg?: number;
  lastDonationAt?: Date | null;
  lastAlertedAt?: Date | null;
  isAvailable?: boolean;
}

/** Defaults describe an eligible O+ male, 30 years old, 1 km from Ambala. */
export async function createDonor(f: DonorFixture = {}, now = new Date()): Promise<string> {
  const n = ++seq;
  const user = await prisma.user.create({
    data: {
      name: f.name ?? `Donor ${n}`,
      email: `donor-fixture-${n}@example.com`,
      phone: '+91 90000 00000',
      role: 'DONOR',
      passwordHash: 'fixture-not-a-real-hash', // fixtures never log in
    },
  });
  await prisma.donorProfile.create({
    data: {
      userId: user.id,
      bloodGroup: toDbBloodGroup(f.group ?? 'O+'),
      sex: f.sex ?? 'MALE',
      dateOfBirth: f.dateOfBirth ?? yearsAgo(30, now),
      weightKg: f.weightKg ?? 70,
      city: 'Ambala',
      lastDonationAt: f.lastDonationAt ?? null,
      lastAlertedAt: f.lastAlertedAt ?? null,
      isAvailable: f.isAvailable ?? true,
    },
  });
  const km = f.km === undefined ? 1 : f.km;
  if (km !== null) await setDonorLocation(user.id, kmNorth(f.origin ?? AMBALA, km));
  return user.id;
}

export async function createRequest(opts: {
  hospitalId: string;
  group: BloodGroup;
  unitsNeeded?: number;
  radiusKm?: number;
  status?: RequestStatus;
  urgency?: Urgency;
}) {
  const staff = await prisma.user.create({
    data: {
      name: 'Staff',
      email: `staff-fixture-${++seq}@example.com`,
      phone: '+91 90000 00000',
      role: 'HOSPITAL_STAFF',
      hospitalId: opts.hospitalId,
      passwordHash: 'fixture-not-a-real-hash',
    },
  });
  return prisma.bloodRequest.create({
    data: {
      hospitalId: opts.hospitalId,
      createdById: staff.id,
      source: 'HOSPITAL',
      patientInitials: 'RK',
      bloodGroup: toDbBloodGroup(opts.group),
      unitsNeeded: opts.unitsNeeded ?? 1,
      urgency: opts.urgency ?? 'CRITICAL',
      status: opts.status ?? 'OPEN',
      currentRadiusKm: opts.radiusKm ?? 5,
      neededBy: new Date(Date.now() + 6 * 60 * 60 * 1000),
    },
  });
}

/** Records donors as NOTIFIED for a request (what a matching pass would do). */
export async function notifyDonors(requestId: string, donorIds: string[]) {
  await prisma.donorResponse.createMany({ data: donorIds.map((donorId) => ({ requestId, donorId })) });
}

export async function createStaff(hospitalId: string) {
  return prisma.user.create({
    data: {
      name: 'Nurse Kaur',
      email: `staff-${++seq}@example.com`,
      phone: '+91 91111 11111',
      role: 'HOSPITAL_STAFF',
      hospitalId,
      passwordHash: 'fixture-not-a-real-hash',
    },
  });
}
