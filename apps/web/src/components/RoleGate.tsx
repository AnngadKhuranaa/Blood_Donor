"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { Logo } from "@/components/Logo";
import { api, isApiError } from "@/lib/api";
import { HOME_FOR_ROLE } from "@/lib/format";
import { RealtimeProvider } from "@/lib/realtime";
import type { Me, Role } from "@/lib/types";
import { useLoad } from "@/lib/useLoad";

const UserContext = createContext<Me | null>(null);

/** The signed-in user. Only valid inside a RoleGate. */
export function useUser(): Me {
  const user = useContext(UserContext);
  if (!user) throw new Error("useUser must be used inside RoleGate");
  return user;
}

/**
 * Client-side guard for each role's area (/donor, /console, /family, /admin).
 * Auth cookies belong to the API origin, so the browser (not the Next server) is what can prove
 * the session: GET /auth/me. Signed out -> /login; wrong role -> that role's own home.
 * The API enforces roles on every call anyway; this only routes to the right screens.
 */
export function RoleGate({
  role,
  tone = "light",
  children,
}: {
  role: Role;
  tone?: "light" | "dark";
  children: ReactNode;
}) {
  const router = useRouter();
  const { data: user, error } = useLoad(api.auth.me);
  const loggedOut = isApiError(error) && error.status === 401;
  const redirect = loggedOut ? "/login" : user && user.role !== role ? HOME_FOR_ROLE[user.role] : null;

  useEffect(() => {
    if (redirect) router.replace(redirect);
  }, [redirect, router]);

  if (user && user.role === role) {
    return (
      <UserContext value={user}>
        <RealtimeProvider>{children}</RealtimeProvider>
      </UserContext>
    );
  }

  if (error && !loggedOut) {
    return (
      <Splash tone={tone}>
        <p className="font-semibold">We couldn&apos;t load your account</p>
        <p className="text-sm opacity-80">{error instanceof Error ? error.message : "Please try again."}</p>
        <button type="button" className="underline underline-offset-4" onClick={() => window.location.reload()}>
          Try again
        </button>
      </Splash>
    );
  }

  return (
    <Splash tone={tone}>
      <Logo className="size-12 motion-safe:animate-heartbeat" title={null} />
      <span className="sr-only">Loading…</span>
    </Splash>
  );
}

function Splash({ tone, children }: { tone: "light" | "dark"; children: ReactNode }) {
  return (
    <div
      role="status"
      className={`flex min-h-dvh flex-1 flex-col items-center justify-center gap-3 px-6 text-center ${
        tone === "dark" ? "bg-console-bg text-critical" : "bg-cream text-blood"
      }`}
    >
      {children}
    </div>
  );
}
