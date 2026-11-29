import { z } from 'zod';
import { latLngSchema } from '../../lib/geo.js';

export const registerHospitalSchema = z.object({
  name: z.string().trim().min(2).max(150),
  address: z.string().trim().min(5).max(300),
  city: z.string().trim().min(1).max(100),
  phone: z
    .string()
    .trim()
    .regex(/^\+?[0-9 -]{7,20}$/, 'Invalid phone number'),
  licenseNumber: z.string().trim().toUpperCase().min(3).max(50),
  // Required: matching measures donor distance from here.
  location: latLngSchema,
});

/** "30.3782,76.7767" -> { lat, lng } */
const nearSchema = z
  .string()
  .transform((s, ctx) => {
    const parts = s.split(',').map((p) => p.trim());
    const [lat, lng] = parts.map(Number);
    if (parts.length !== 2 || parts.some((p) => p === '') || lat === undefined || lng === undefined) {
      ctx.addIssue({ code: 'custom', message: 'Expected "lat,lng"' });
      return z.NEVER;
    }
    return { lat, lng };
  })
  .pipe(latLngSchema);

export const listHospitalsQuerySchema = z.object({
  // Public listing only ever shows verified hospitals; the param is accepted for clarity
  // but anything other than "true" is rejected. Admins use /admin/hospitals for the rest.
  verified: z.literal('true').optional(),
  near: nearSchema.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const adminListQuerySchema = z.object({
  status: z.enum(['PENDING', 'VERIFIED', 'REJECTED']).default('PENDING'),
});

export const idParamSchema = z.object({ id: z.uuid() });

export type RegisterHospitalInput = z.infer<typeof registerHospitalSchema>;
export type ListHospitalsQuery = z.infer<typeof listHospitalsQuerySchema>;
