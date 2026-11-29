import type { ReactNode } from "react";
import { Logo } from "./Logo";

/** Shared class strings for the donor side. Plain strings so they work on <button>, <a> and <Link>. */
export const btn = {
  primary:
    "inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-blood px-6 font-semibold text-white shadow-soft transition hover:bg-blood-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blood disabled:cursor-not-allowed disabled:opacity-60",
  secondary:
    "inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-white px-6 font-semibold text-ink ring-1 ring-line transition hover:bg-cream-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blood disabled:cursor-not-allowed disabled:opacity-60",
  ghost:
    "inline-flex min-h-10 items-center justify-center gap-2 rounded-full px-4 text-sm font-medium text-ink-muted transition hover:bg-ink/5 hover:text-ink focus-visible:outline-2 focus-visible:outline-blood",
};

export const input =
  "block w-full rounded-xl border-0 bg-white px-4 py-3 text-ink ring-1 ring-line placeholder:text-ink-muted/60 focus:ring-2 focus:ring-blood focus:outline-none";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-3xl bg-white p-5 shadow-soft sm:p-6 ${className}`}>{children}</section>;
}

/** Splash while auth/profile load: the logo beats. */
export function FullScreenLoader({ label = "Loading" }: { label?: string }) {
  return (
    <div className="flex min-h-dvh flex-1 items-center justify-center bg-cream text-blood" role="status">
      <Logo className="size-12 motion-safe:animate-heartbeat" title={null} />
      <span className="sr-only">{label}…</span>
    </div>
  );
}

export function ErrorNote({ children, tone = "light" }: { children: ReactNode; tone?: "light" | "inverse" }) {
  return (
    <p
      role="alert"
      className={
        tone === "inverse"
          ? "rounded-2xl bg-white/15 px-4 py-3 text-sm font-medium text-white ring-1 ring-white/30"
          : "rounded-2xl bg-blood-soft px-4 py-3 text-sm font-medium text-blood-dark"
      }
    >
      {children}
    </p>
  );
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Something went wrong. Please try again.";
}
