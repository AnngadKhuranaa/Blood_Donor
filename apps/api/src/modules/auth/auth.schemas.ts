import { z } from 'zod';

/** Roles a user may pick at sign-up. ADMIN is never self-registered. */
export const SELF_REGISTER_ROLES = ['DONOR', 'FAMILY', 'HOSPITAL_STAFF'] as const;

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email().max(254));

export const registerSchema = z
  .object({
    name: z.string().trim().min(1).max(100),
    email,
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9 ]{7,20}$/, 'Invalid phone number'),
    password: z.string().min(8).max(72), // bcrypt ignores bytes past 72
    role: z.enum(SELF_REGISTER_ROLES),
    hospitalId: z.uuid().optional(),
  })
  .superRefine((v, ctx) => {
    if (v.role === 'HOSPITAL_STAFF' && !v.hospitalId) {
      ctx.addIssue({ code: 'custom', path: ['hospitalId'], message: 'Required for HOSPITAL_STAFF' });
    }
    if (v.role !== 'HOSPITAL_STAFF' && v.hospitalId) {
      ctx.addIssue({ code: 'custom', path: ['hospitalId'], message: 'Only HOSPITAL_STAFF can have a hospital' });
    }
  });

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(72),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
