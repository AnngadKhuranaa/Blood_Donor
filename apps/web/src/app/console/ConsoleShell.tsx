"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Logo } from "@/components/Logo";
import { useUser } from "@/components/RoleGate";
import { api } from "@/lib/api";
import { useRealtimeEvents, useRealtimeStatus } from "@/lib/realtime";
import { useLoad } from "@/lib/useLoad";

/**
 * Console frame: one 48px top bar (hospital, tabs, connection, New request, user menu) over the
 * page. The dashboard runs edge to edge at viewport height; other console pages get a container.
 * z-[1100] keeps the bar and its menu above Leaflet's panes and controls (z 400-1000).
 */
export function ConsoleShell({ children }: { children: ReactNode }) {
  const user = useUser();
  const pathname = usePathname();
  const pending = useLoad(() => api.staff.list("PENDING_VERIFICATION"));
  const pendingCount = pending.data?.length ?? 0;
  const verified = user.hospital?.verificationStatus === "VERIFIED";
  const isDashboard = pathname === "/console";

  // A family request arriving, or one being confirmed/rejected, changes the badge.
  useRealtimeEvents((e) => {
    if (e.type === "request:update") pending.reload();
  });

  const tabs = [
    { href: "/console", label: "Dashboard", active: isDashboard || pathname.startsWith("/console/requests") },
    { href: "/console/pending", label: "Family requests", active: pathname === "/console/pending", count: pendingCount },
  ];

  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-console-bg text-console-text lg:h-dvh lg:min-h-0">
      <header className="sticky top-0 z-[1100] flex min-h-12 shrink-0 flex-wrap items-center gap-x-5 border-b border-console-border bg-console-bg px-4">
        <Link href="/console" className="flex h-12 items-center gap-2.5 text-critical" aria-label="Pulse console home">
          <Logo className="size-5" title={null} />
          <span className="flex items-baseline gap-2 text-[13px]">
            <span className="font-semibold text-console-text">{user.hospital?.name ?? "No hospital"}</span>
            {user.hospital?.city && <span className="hidden text-console-muted sm:inline">{user.hospital.city}</span>}
          </span>
        </Link>

        <nav aria-label="Console" className="order-last -mx-1 flex h-10 w-full gap-1 sm:order-none sm:h-12 sm:w-auto">
          {tabs.map((t) => (
            <Link
              key={t.href}
              href={t.href}
              aria-current={t.active ? "page" : undefined}
              className={`inline-flex items-center gap-2 border-b-2 px-2 text-[13px] transition-colors ${
                t.active ? "border-console-text text-console-text" : "border-transparent text-console-muted hover:text-console-text"
              }`}
            >
              {t.label}
              {!!t.count && (
                <span className="rounded border border-high/40 px-1.5 font-mono text-[11px] leading-4 text-high tabular-nums">
                  {t.count}
                  <span className="sr-only"> waiting for confirmation</span>
                </span>
              )}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex h-12 items-center gap-3">
          <ConnectionStatus />
          <Link
            href="/console/new"
            className="inline-flex h-8 items-center rounded-md bg-critical px-3 text-[13px] font-medium text-white transition-colors hover:bg-critical/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-critical"
          >
            New request
          </Link>
          <UserMenu />
        </div>
      </header>

      {!verified && (
        <p className="border-b border-console-border px-4 py-2 text-[13px] text-high">
          Awaiting verification by a Pulse admin. You can&apos;t raise requests or alert donors yet.
        </p>
      )}

      {isDashboard ? (
        <main className="flex min-h-0 flex-1 flex-col">{children}</main>
      ) : (
        <main className="min-h-0 flex-1 lg:overflow-y-auto">
          <div className="mx-auto flex w-full max-w-7xl flex-col gap-6 px-4 py-6 lg:px-8 lg:py-8">{children}</div>
        </main>
      )}
    </div>
  );
}

/** Socket state as colour + word. */
function ConnectionStatus() {
  const live = useRealtimeStatus();
  return (
    <span className="inline-flex items-center gap-1.5 text-[12px] text-console-muted" role="status">
      <span className={`size-1.5 rounded-full ${live ? "bg-fulfilled" : "bg-high"}`} aria-hidden />
      {live ? "Live" : "Reconnecting"}
    </span>
  );
}

function UserMenu() {
  const user = useUser();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const initials = user.name
    .split(/\s+/)
    .filter((w) => /^[A-Za-z]/.test(w))
    .slice(-2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function signOut() {
    await api.auth.logout().catch(() => undefined);
    router.replace("/login");
  }

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-8 items-center gap-2 rounded-md px-1.5 text-[13px] text-console-muted transition-colors hover:bg-console-raised hover:text-console-text"
      >
        <span className="grid size-6 place-items-center rounded border border-console-border font-mono text-[11px] text-console-text">
          {initials || "?"}
        </span>
        <span className="hidden lg:inline">{user.name}</span>
      </button>
      {open && (
        <div role="menu" className="absolute top-full right-0 mt-1 w-60 rounded-md border border-console-border bg-console-surface py-1 text-[13px]">
          <div className="border-b border-console-border px-3 py-2">
            <p className="font-medium text-console-text">{user.name}</p>
            <p className="truncate text-console-muted">{user.email}</p>
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={signOut}
            className="block w-full px-3 py-2 text-left text-console-muted hover:bg-console-raised hover:text-console-text"
          >
            Sign out
          </button>
        </div>
      )}
    </div>
  );
}
