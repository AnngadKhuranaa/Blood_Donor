import { z } from 'zod';
import { prisma } from './prisma.js';
import { AppError } from './errors.js';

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

export async function setDonorLocation(userId: string, point: LatLng): Promise<void> {
  const { lat, lng } = latLngSchema.parse(point);
  const updated = await prisma.$executeRaw`
    UPDATE "DonorProfile"
    SET "location" = ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography
    WHERE "userId" = ${userId}::uuid
  `;
  if (updated === 0) throw AppError.notFound('Donor profile not found');
}

export async function setHospitalLocation(hospitalId: string, point: LatLng): Promise<void> {
  const { lat, lng } = latLngSchema.parse(point);
  const updated = await prisma.$executeRaw`
    UPDATE "Hospital"
    SET "location" = ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography
    WHERE "id" = ${hospitalId}::uuid
  `;
  if (updated === 0) throw AppError.notFound('Hospital not found');
}
