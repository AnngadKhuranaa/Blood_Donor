"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Logo } from "@/components/Logo";
import { useUser } from "@/components/RoleGate";
import { cbtn } from "@/components/console/ui";
import { api } from "@/lib/api";
import { useRealtimeEvents, useRealtimeStatus } from "@/lib/realtime";
import { useLoad } from "@/lib/useLoad";

/** Dark, desktop-first frame: sidebar on large screens, top bar on small ones. */
export function ConsoleShell({ children }: { children: ReactNode }) {
  const user = useUser();
  const router = useRouter();
  const pathname = usePathname();
  const live = useRealtimeStatus();
  const pending = useLoad(() => api.staff.list("PENDING_VERIFICATION"));
  const pendingCount = pending.data?.length ?? 0;
  const verified = user.hospital?.verificationStatus === "VERIFIED";

  // A family request arriving, or one being confirmed/rejected, changes the badge.
  useRealtimeEvents((e) => {
    if (e.type === "request:update") pending.reload();
  });

  async function signOut() {
    await api.auth.logout().catch(() => undefined);
    router.replace("/login");
  }

  const nav = [
    { href: "/console", label: "Live requests", match: (p: string) => p === "/console" || p.startsWith("/console/requests") },
    { href: "/console/new", label: "New request", match: (p: string) => p === "/console/new" },
    { href: "/console/pending", label: "Family requests", match: (p: string) => p === "/console/pending", badge: pendingCount },
  ];

  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-console-bg text-console-text lg:flex-row">
      <aside className="flex shrink-0 flex-col gap-4 border-b border-console-border bg-console-surface px-4 py-3 lg:sticky lg:top-0 lg:h-dvh lg:w-64 lg:border-r lg:border-b-0 lg:px-5 lg:py-6">
        <div className="flex items-center justify-between gap-3 lg:flex-col lg:items-start">
          <Link href="/console" className="inline-flex items-center gap-2 font-semibold text-critical">
            <Logo className="size-7" title={null} />
            <span className="text-lg text-console-text">
              Pulse <span className="font-normal text-console-muted">Console</span>
            </span>
          </Link>
          <div className="text-right text-sm lg:text-left">
            <p className="font-medium text-console-text">{user.hospital?.name ?? "No hospital"}</p>
            <p className="text-xs text-console-muted">{user.name}</p>
          </div>
        </div>

        <nav aria-label="Console" className="-mx-1 flex gap-1 overflow-x-auto lg:mx-0 lg:flex-col">
          {nav.map((item) => {
            const active = item.match(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`inline-flex shrink-0 items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                  active ? "bg-console-raised text-console-text" : "text-console-muted hover:bg-console-raised hover:text-console-text"
                }`}
              >
                {item.label}
                {!!item.badge && (
                  <span className="rounded-full bg-high px-2 py-0.5 font-mono text-xs font-bold text-console-bg">
                    {item.badge}
                    <span className="sr-only"> waiting</span>
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        <div className="hidden flex-col gap-2 lg:mt-auto lg:flex">
          <span className={`inline-flex items-center gap-2 text-xs ${live ? "text-fulfilled" : "text-console-muted"}`}>
            <span className={`size-2 rounded-full ${live ? "bg-fulfilled" : "bg-console-border"}`} aria-hidden />
            {live ? "Live updates on" : "Reconnecting…"}
          </span>
          <button type="button" onClick={signOut} className={`${cbtn.ghost} justify-start px-0`}>
            Sign out
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {!verified && (
          <p className="border-b border-high/30 bg-high/10 px-4 py-2.5 text-sm text-high lg:px-8">
            Your hospital is awaiting verification by a Pulse admin. You can&apos;t raise requests or alert donors yet.
          </p>
        )}
        <main className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 lg:px-8 lg:py-8">{children}</main>
        <div className="flex items-center justify-between border-t border-console-border px-4 py-3 lg:hidden">
          <span className={`inline-flex items-center gap-2 text-xs ${live ? "text-fulfilled" : "text-console-muted"}`}>
            <span className={`size-2 rounded-full ${live ? "bg-fulfilled" : "bg-console-border"}`} aria-hidden />
            {live ? "Live updates on" : "Reconnecting…"}
          </span>
          <button type="button" onClick={signOut} className={cbtn.ghost}>
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
