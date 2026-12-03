"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";

/**
 * Last-resort boundary: an error in the root layout replaces the whole document, so this renders
 * its own <html>/<body> without the app's styles (kept deliberately plain).
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    Sentry.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", padding: "2rem", maxWidth: 480 }}>
        <title>Something went wrong · Pulse</title>
        <h1 style={{ fontSize: "1.25rem" }}>Something went wrong</h1>
        <p>Pulse hit an unexpected error. It has been reported.</p>
        <button type="button" onClick={() => retry()} style={{ padding: "0.5rem 1rem", marginTop: "1rem" }}>
          Try again
        </button>
      </body>
    </html>
  );
}
