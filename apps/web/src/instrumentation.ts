import * as Sentry from "@sentry/nextjs";

/** Server-side Sentry (Node + edge runtimes). Same DSN as the browser; no-op when unset. */
export function register() {
  const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) return;
  Sentry.init({
    dsn,
    environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
    tracesSampleRate: 0,
    dataCollection: { userInfo: false, cookies: false, httpBodies: [] },
  });
}

// Errors thrown while rendering server components / route handlers.
export const onRequestError = Sentry.captureRequestError;
