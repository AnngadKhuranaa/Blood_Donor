"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Wordmark } from "@/components/Logo";
import { btn } from "@/components/ui";
import { api } from "@/lib/api";
import { forgetPushToken } from "@/lib/push";
import { useRealtimeStatus } from "@/lib/realtime";

/** Slim donor top bar: wordmark, live state, and a menu (fits a 390px screen). */
export function DonorHeader() {
  const router = useRouter();
  const live = useRealtimeStatus();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function signOut() {
    await forgetPushToken(); // before logout: it needs the session
    await api.auth.logout().catch(() => undefined); // cookies are cleared server-side; leave either way
    router.replace("/login");
  }

  const item = "block w-full rounded-xl px-3 py-2.5 text-left text-[15px] hover:bg-cream";

  return (
    <header className="flex items-center justify-between gap-2">
      <Link href="/donor" aria-label="Pulse home">
        <Wordmark />
      </Link>
      <div className="flex items-center gap-1">
        <span className={`inline-flex items-center gap-1.5 px-2 text-xs font-medium ${live ? "text-fulfilled-ink" : "text-ink-muted"}`}>
          <span className={`size-2 rounded-full ${live ? "bg-fulfilled" : "bg-ink/25"}`} aria-hidden />
          {live ? "Live" : "Connecting…"}
        </span>
        <div ref={root} className="relative">
          <button type="button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)} className={btn.ghost}>
            Menu
          </button>
          {open && (
            <div role="menu" className="absolute top-full right-0 z-20 mt-1 w-48 rounded-2xl bg-white p-1.5 shadow-lift ring-1 ring-line">
              <Link role="menuitem" href="/donor/history" className={item} onClick={() => setOpen(false)}>
                Donation history
              </Link>
              <Link role="menuitem" href="/donor/onboarding" className={item} onClick={() => setOpen(false)}>
                Edit profile
              </Link>
              <button role="menuitem" type="button" onClick={signOut} className={`${item} text-ink-muted`}>
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
