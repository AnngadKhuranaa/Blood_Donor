import { Prisma } from '../../generated/prisma/client.js';
import type { VerificationStatus } from '../../generated/prisma/enums.js';
import { AppError } from '../../lib/errors.js';
import { setHospitalLocation } from '../../lib/geo.js';
import { prisma } from '../../lib/prisma.js';
import type { ListHospitalsQuery, RegisterHospitalInput } from './hospitals.schemas.js';

const hospitalSelect = {
  id: true,
  name: true,
  address: true,
  city: true,
  phone: true,
  licenseNumber: true,
  verificationStatus: true,
  createdAt: true,
} as const satisfies Prisma.HospitalSelect;

export type HospitalRecord = Prisma.HospitalGetPayload<{ select: typeof hospitalSelect }>;

/** Public registration. Always starts PENDING until an admin verifies it. */
export async function registerHospital(input: RegisterHospitalInput): Promise<HospitalRecord> {
  try {
    return await prisma.$transaction(async (tx) => {
      const { location, ...fields } = input;
      const hospital = await tx.hospital.create({
        data: { ...fields, verificationStatus: 'PENDING' },
        select: hospitalSelect,
      });
      // Same transaction: a hospital without a location must never exist (matching needs it).
      await setHospitalLocation(hospital.id, location, tx);
      return hospital;
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw AppError.conflict('A hospital with this license number is already registered');
    }
    throw err;
  }
}

export interface PublicHospital {
  id: string;
  name: string;
  address: string;
  city: string;
  phone: string;
  lat: number;
  lng: number;
  /** Null when no `near` point was given. */
  distanceKm: number | null;
}

/**
 * Verified hospitals only, nearest first when `near` is given (else alphabetical).
 * Prisma.sql fragments keep every value a bind parameter even though the query is composed.
 */
export async function listVerifiedHospitals({ near, limit }: ListHospitalsQuery): Promise<PublicHospital[]> {
  const origin = near
    ? Prisma.sql`ST_SetSRID(ST_MakePoint(${near.lng}, ${near.lat}), 4326)::geography`
    : null;
  const distance = origin ? Prisma.sql`ST_Distance(h."location", ${origin}) / 1000` : Prisma.sql`NULL::float8`;
  const orderBy = origin ? Prisma.sql`"distanceKm" ASC, h."id"` : Prisma.sql`h."name" ASC, h."id"`;

  const rows = await prisma.$queryRaw<PublicHospital[]>`
    SELECT h."id", h."name", h."address", h."city", h."phone",
           ST_Y(h."location"::geometry) AS "lat",
           ST_X(h."location"::geometry) AS "lng",
           ${distance} AS "distanceKm"
    FROM "Hospital" h
    WHERE h."verificationStatus" = 'VERIFIED' AND h."location" IS NOT NULL
    ORDER BY ${orderBy}
    LIMIT ${limit}
  `;

  return rows.map((r) => ({
    ...r,
    distanceKm: r.distanceKm === null ? null : Math.round(r.distanceKm * 100) / 100,
  }));
}

export async function listHospitalsByStatus(status: VerificationStatus): Promise<HospitalRecord[]> {
  return prisma.hospital.findMany({
    where: { verificationStatus: status },
    orderBy: { createdAt: 'asc' }, // oldest pending first
    select: hospitalSelect,
  });
}

/**
 * Allowed admin decisions, by the status a hospital must currently be in.
 * A VERIFIED hospital can't be rejected here: it may already have live requests.
 */
const ALLOWED_FROM: Record<'VERIFIED' | 'REJECTED', VerificationStatus[]> = {
  VERIFIED: ['PENDING', 'REJECTED'],
  REJECTED: ['PENDING'],
};

export async function setVerificationStatus(
  id: string,
  to: 'VERIFIED' | 'REJECTED',
): Promise<HospitalRecord> {
  // Conditional update = check and write in one statement, so two admins clicking at once
  // can't both succeed from a stale read.
  const { count } = await prisma.hospital.updateMany({
    where: { id, verificationStatus: { in: ALLOWED_FROM[to] } },
    data: { verificationStatus: to },
  });

  const hospital = await prisma.hospital.findUnique({ where: { id }, select: hospitalSelect });
  if (!hospital) throw AppError.notFound('Hospital not found');
  if (count === 0) {
    throw AppError.conflict(`Hospital is ${hospital.verificationStatus}; cannot change it to ${to}`);
  }
  return hospital;
}
