import { z } from 'zod';
import { BLOOD_GROUPS } from '../../config/rules.js';
import { latLngSchema } from '../../lib/geo.js';

/** "YYYY-MM-DD" -> Date at 00:00 UTC (matches the @db.Date column). */
const pastDate = z.iso
  .date()
  .transform((s) => new Date(`${s}T00:00:00Z`))
  .refine((d) => d.getTime() <= Date.now(), 'Must be in the past')
  .refine((d) => d.getUTCFullYear() >= 1900, 'Must be after 1900');

/**
 * Full replace of the donor profile (PUT). Used by onboarding, so location may come along;
 * later moves go through PUT /donors/me/location.
 * Under-age donors are accepted here on purpose: eligibility reports it, the profile still exists.
 */
export const upsertProfileSchema = z.object({
  bloodGroup: z.enum(BLOOD_GROUPS),
  sex: z.enum(['MALE', 'FEMALE']),
  dateOfBirth: pastDate,
  weightKg: z.number().positive().max(300),
  city: z.string().trim().min(1).max(100),
  location: latLngSchema.optional(),
});

export const locationSchema = latLngSchema;

export const availabilitySchema = z.object({ isAvailable: z.boolean() });

/** null clears the token (e.g. push permission revoked, logout on this device). */
export const fcmTokenSchema = z.object({ token: z.string().trim().min(1).max(4096).nullable() });

export type UpsertProfileInput = z.infer<typeof upsertProfileSchema>;
