import * as Sentry from "@sentry/nextjs";

// Browser errors -> Sentry. No-op without NEXT_PUBLIC_SENTRY_DSN (dev). NEXT_PUBLIC_* is inlined
// at build time, so changing it on Vercel needs a redeploy.
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn) {
  Sentry.init({
    dsn,
    environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
    // Errors only. No tracing, no session replay (replay would record donor details on screen).
    tracesSampleRate: 0,
    dataCollection: { userInfo: false, cookies: false, httpBodies: [] },
  });
}

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
