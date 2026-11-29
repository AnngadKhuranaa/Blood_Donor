import type { BloodGroup } from '../../config/rules.js';
import { fromDbBloodGroup, toDbBloodGroup } from '../../domain/compatibility.js';
import { checkEligibility, type IneligibilityReason } from '../../domain/eligibility.js';
import type { Sex } from '../../generated/prisma/enums.js';
import { AppError } from '../../lib/errors.js';
import { getDonorLocation, setDonorLocation, type LatLng } from '../../lib/geo.js';
import { prisma } from '../../lib/prisma.js';
import type { UpsertProfileInput } from './donors.schemas.js';

export interface DonorProfileView {
  bloodGroup: BloodGroup;
  sex: Sex;
  dateOfBirth: string; // YYYY-MM-DD
  weightKg: number;
  city: string;
  location: LatLng | null;
  lastDonationAt: Date | null;
  isAvailable: boolean;
  /** The token itself is never sent back to the client. */
  pushEnabled: boolean;
  eligibility: {
    eligible: boolean;
    eligibleAgainOn: string | null; // YYYY-MM-DD
    reasons: IneligibilityReason[];
  };
}

const toIsoDate = (d: Date) => d.toISOString().slice(0, 10);

const profileNotFound = () => AppError.notFound('Donor profile not found. Complete onboarding first.');

export async function getProfile(userId: string, now = new Date()): Promise<DonorProfileView> {
  const [profile, location] = await Promise.all([
    prisma.donorProfile.findUnique({
      where: { userId },
      select: {
        bloodGroup: true,
        sex: true,
        dateOfBirth: true,
        weightKg: true,
        city: true,
        lastDonationAt: true,
        isAvailable: true,
        fcmToken: true,
      },
    }),
    getDonorLocation(userId),
  ]);
  if (!profile) throw profileNotFound();

  const weightKg = profile.weightKg.toNumber();
  const eligibility = checkEligibility({ ...profile, weightKg }, now);

  return {
    bloodGroup: fromDbBloodGroup(profile.bloodGroup),
    sex: profile.sex,
    dateOfBirth: toIsoDate(profile.dateOfBirth),
    weightKg,
    city: profile.city,
    location,
    lastDonationAt: profile.lastDonationAt,
    isAvailable: profile.isAvailable,
    pushEnabled: profile.fcmToken !== null,
    eligibility: {
      eligible: eligibility.eligible,
      eligibleAgainOn: eligibility.eligibleAgainOn && toIsoDate(eligibility.eligibleAgainOn),
      reasons: eligibility.reasons,
    },
  };
}

/** Creates or fully replaces the profile. Location (if given) is written in the same transaction. */
export async function upsertProfile(userId: string, input: UpsertProfileInput): Promise<DonorProfileView> {
  const data = {
    bloodGroup: toDbBloodGroup(input.bloodGroup),
    sex: input.sex,
    dateOfBirth: input.dateOfBirth,
    weightKg: input.weightKg,
    city: input.city,
  };

  await prisma.$transaction(async (tx) => {
    await tx.donorProfile.upsert({
      where: { userId },
      create: { userId, ...data },
      update: data,
    });
    if (input.location) await setDonorLocation(userId, input.location, tx);
  });

  return getProfile(userId);
}

export async function setLocation(userId: string, point: LatLng): Promise<DonorProfileView> {
  // setDonorLocation throws 404 if there is no profile row.
  await setDonorLocation(userId, point);
  return getProfile(userId);
}

export async function setAvailability(userId: string, isAvailable: boolean): Promise<DonorProfileView> {
  const { count } = await prisma.donorProfile.updateMany({ where: { userId }, data: { isAvailable } });
  if (count === 0) throw profileNotFound();
  return getProfile(userId);
}

export async function setFcmToken(userId: string, token: string | null): Promise<void> {
  const { count } = await prisma.donorProfile.updateMany({ where: { userId }, data: { fcmToken: token } });
  if (count === 0) throw profileNotFound();
}

/** Most recent first. Capped: a donor gives at most ~4 times a year. */
export async function listDonations(userId: string) {
  return prisma.donation.findMany({
    where: { donorId: userId },
    orderBy: { donatedAt: 'desc' },
    take: 100,
    select: {
      id: true,
      donatedAt: true,
      requestId: true,
      hospital: { select: { id: true, name: true, city: true } },
    },
  });
}
