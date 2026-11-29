import { z } from 'zod';
import type { Prisma } from '../generated/prisma/client.js';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';

/** The shared client or a transaction client, so geo writes can join a caller's transaction. */
type Db = Prisma.TransactionClient;

export const latLngSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});
export type LatLng = z.infer<typeof latLngSchema>;

/*
 * Geo writes go through raw SQL because Prisma can't write Unsupported("geography") columns.
 * $executeRaw with a tagged template sends every ${value} as a bind parameter ($1, $2, ...),
 * never string-concatenated, so this is safe from SQL injection.
 * Note: PostGIS points are (longitude, latitude) — X then Y.
 */

export async function setDonorLocation(userId: string, point: LatLng, db: Db = prisma): Promise<void> {
  const { lat, lng } = latLngSchema.parse(point);
  const updated = await db.$executeRaw`
    UPDATE "DonorProfile"
    SET "location" = ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography
    WHERE "userId" = ${userId}::uuid
  `;
  if (updated === 0) throw AppError.notFound('Donor profile not found');
}

export async function setHospitalLocation(
  hospitalId: string,
  point: LatLng,
  db: Db = prisma,
): Promise<void> {
  const { lat, lng } = latLngSchema.parse(point);
  const updated = await db.$executeRaw`
    UPDATE "Hospital"
    SET "location" = ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography
    WHERE "id" = ${hospitalId}::uuid
  `;
  if (updated === 0) throw AppError.notFound('Hospital not found');
}

/** Reads a donor's location back as lat/lng. Null if the donor has no profile or no location yet. */
export async function getDonorLocation(userId: string, db: Db = prisma): Promise<LatLng | null> {
  const rows = await db.$queryRaw<{ lat: number; lng: number }[]>`
    SELECT ST_Y("location"::geometry) AS lat, ST_X("location"::geometry) AS lng
    FROM "DonorProfile"
    WHERE "userId" = ${userId}::uuid AND "location" IS NOT NULL
  `;
  return rows[0] ?? null;
}
