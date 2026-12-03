import * as Sentry from '@sentry/node';
import { env } from '../config/env.js';

/**
 * Error reporting only (no performance tracing): unexpected 500s, worker jobs that used up their
 * retries, and uncaught exceptions/rejections (Sentry's default global handlers).
 * No-op when SENTRY_DSN is unset, so dev and tests never report.
 */
export function initSentry(service: 'api' | 'worker'): void {
  if (!env.SENTRY_DSN) return;
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV,
    release: env.SENTRY_RELEASE,
    initialScope: { tags: { service } },
    // Donor names, phones and locations are sensitive: send stack traces, not data. The SDK's
    // defaults would attach cookies (our JWTs), request bodies, DB query params and job payloads.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    tracesSampleRate: 0,
  });
}

/** Safe to call when Sentry isn't initialised (does nothing). */
export function reportError(err: unknown, context?: Record<string, unknown>): void {
  Sentry.captureException(err, context && { extra: context });
}

/** Flush pending events before the process exits (graceful shutdown). */
export async function flushSentry(): Promise<void> {
  await Sentry.flush(2_000);
}
