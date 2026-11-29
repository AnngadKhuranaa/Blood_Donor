"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { FullScreenLoader, btn } from "@/components/ui";
import { api, isApiError } from "@/lib/api";
import { DonorRealtimeProvider } from "@/lib/realtime";
import type { User } from "@/lib/types";
import { useLoad } from "@/lib/useLoad";

const UserContext = createContext<User | null>(null);

/** The logged-in donor. Only valid inside the /donor area (DonorGate guarantees it). */
export function useDonor(): User {
  const user = useContext(UserContext);
  if (!user) throw new Error("useDonor must be used inside DonorGate");
  return user;
}

/**
 * Client-side guard for /donor/*. Auth cookies belong to the API origin, so the browser (not the
 * Next server) is what can prove the session: GET /auth/me, then open the socket.
 * The API enforces roles on every call anyway; this only picks the right screen.
 */
export function DonorGate({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { data: user, error } = useLoad(api.auth.me);
  const loggedOut = isApiError(error) && error.status === 401;

  useEffect(() => {
    if (loggedOut) router.replace("/login");
  }, [loggedOut, router]);

  if (user?.role === "DONOR") {
    return (
      <UserContext value={user}>
        <DonorRealtimeProvider>{children}</DonorRealtimeProvider>
      </UserContext>
    );
  }

  if (user) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="text-xl font-semibold">This area is for donors</h1>
        <p className="text-ink-muted">You&apos;re signed in with a different kind of account.</p>
        <Link href="/" className={btn.secondary}>
          Back to Pulse
        </Link>
      </main>
    );
  }

  if (error && !loggedOut) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
        <h1 className="text-xl font-semibold">We couldn&apos;t load your account</h1>
        <p className="text-ink-muted">{error instanceof Error ? error.message : "Please try again."}</p>
        <button type="button" className={btn.primary} onClick={() => window.location.reload()}>
          Try again
        </button>
      </main>
    );
  }

  return <FullScreenLoader />;
}
