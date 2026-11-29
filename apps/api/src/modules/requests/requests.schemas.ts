import { z } from 'zod';
import { BLOOD_GROUPS, REQUESTS } from '../../config/rules.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export const createRequestSchema = z.object({
  /** Required for FAMILY; HOSPITAL_STAFF always use their own hospital. */
  hospitalId: z.uuid().optional(),
  // Initials only: patient privacy (no full names in a system that broadcasts to donors).
  patientInitials: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z. ]{1,8}$/, 'Initials only (letters, dots, spaces; max 8)'),
  bloodGroup: z.enum(BLOOD_GROUPS),
  unitsNeeded: z.number().int().min(1).max(REQUESTS.MAX_UNITS),
  urgency: z.enum(['CRITICAL', 'HIGH', 'NORMAL']),
  neededBy: z.iso
    .datetime({ offset: true })
    .transform((s) => new Date(s))
    .refine((d) => d.getTime() > Date.now(), 'Must be in the future')
    .refine(
      (d) => d.getTime() <= Date.now() + REQUESTS.MAX_NEEDED_BY_DAYS * DAY_MS,
      `Must be within ${REQUESTS.MAX_NEEDED_BY_DAYS} days`,
    ),
  notes: z.string().trim().max(500).optional(),
});

export const rejectRequestSchema = z.object({
  reason: z.string().trim().min(3).max(300),
});

export const requestIdParamSchema = z.object({ id: z.uuid() });

export const hospitalRequestsQuerySchema = z.object({
  status: z
    .enum(['PENDING_VERIFICATION', 'OPEN', 'FULFILLED', 'CANCELLED', 'EXPIRED', 'REJECTED'])
    .optional(),
});

export type CreateRequestInput = z.infer<typeof createRequestSchema>;
