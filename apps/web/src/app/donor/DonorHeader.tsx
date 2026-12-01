"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Wordmark } from "@/components/Logo";
import { btn } from "@/components/ui";
import { api } from "@/lib/api";
import { forgetPushToken } from "@/lib/push";
import { useRealtimeStatus } from "@/lib/realtime";

export function DonorHeader() {
  const router = useRouter();
  const live = useRealtimeStatus();

  async function signOut() {
    await forgetPushToken(); // before logout: it needs the session
    await api.auth.logout().catch(() => undefined); // cookies are cleared server-side; leave either way
    router.replace("/login");
  }

  return (
    <header className="flex items-center justify-between gap-2">
      <Link href="/donor" aria-label="Pulse home">
        <Wordmark />
      </Link>
      <nav className="flex items-center gap-1">
        <span
          className={`mr-1 hidden items-center gap-1.5 text-xs font-medium sm:inline-flex ${live ? "text-fulfilled-ink" : "text-ink-muted"}`}
        >
          <span className={`size-2 rounded-full ${live ? "bg-fulfilled" : "bg-ink/25"}`} aria-hidden />
          {live ? "Live alerts on" : "Connecting…"}
        </span>
        <Link href="/donor/history" className={btn.ghost}>
          History
        </Link>
        <button type="button" onClick={signOut} className={btn.ghost}>
          Sign out
        </button>
      </nav>
    </header>
  );
}
