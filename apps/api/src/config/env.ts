import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  LOG_LEVEL: z
    .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
    .default('info'),
  /** Allowed browser origins (the web app), comma-separated. Used by CORS, Socket.io and the CSRF origin check. */
  CORS_ORIGIN: z
    .string()
    .default('http://localhost:3001')
    .transform((v) => v.split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean))
    .pipe(z.array(z.url()).min(1)),
  /**
   * 'lax' when web and API share a registrable domain (app.example.com + api.example.com) or in dev.
   * 'none' when they are on unrelated domains (*.vercel.app + *.azurecontainerapps.io): the cookie is
   * then third-party, so it must be Secure, and is also Partitioned (CHIPS) so Chrome keeps sending it.
   */
  COOKIE_SAMESITE: z.enum(['lax', 'none']).default('lax'),
  DATABASE_URL: z.string().url(),
  /** BullMQ. The API enqueues; the worker (npm run worker) processes. */
  REDIS_URL: z.string().url().default('redis://localhost:6380'),
  /** Public web app URL, used for links in notifications. */
  APP_URL: z.string().url().default('http://localhost:3001'),

  // Email. If SMTP_HOST is unset, emails are logged instead of sent (dev).
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  EMAIL_FROM: z.string().default('Pulse <alerts@pulse.local>'),

  // FCM web push via a Firebase service account. All three or none; if unset, push is skipped.
  FIREBASE_PROJECT_ID: z.string().optional(),
  FIREBASE_CLIENT_EMAIL: z.string().optional(),
  /** Paste with literal \n sequences; they are turned into newlines. */
  FIREBASE_PRIVATE_KEY: z.string().optional(),

  // Auth
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 chars'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 chars'),
  /** Seconds. */
  ACCESS_TOKEN_TTL: z.coerce.number().int().positive().default(15 * 60),
  /** Seconds. */
  REFRESH_TOKEN_TTL: z.coerce.number().int().positive().default(7 * 24 * 60 * 60),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(12),

  /**
   * Local testing only: overrides ELIGIBILITY.ALERT_COOLDOWN_MINUTES so one donor can be alerted
   * again quickly. Ignored when NODE_ENV=production (see config/devOverrides.ts). Empty = unset.
   */
  ALERT_COOLDOWN_MINUTES: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.coerce.number().int().min(0).optional(),
  ),

  // Sentry. Unset DSN = Sentry disabled (dev, tests).
  SENTRY_DSN: z.string().optional(),
  SENTRY_ENVIRONMENT: z.string().optional(),
  /** Set to the git SHA by the Docker build (see apps/api/Dockerfile). */
  SENTRY_RELEASE: z.string().optional(),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  // Logger depends on env, so use console here.
  console.error('Invalid environment variables:', z.treeifyError(parsed.error));
  process.exit(1);
}

export const env = parsed.data;
export type Env = typeof env;
