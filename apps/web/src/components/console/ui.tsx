import type { ReactNode } from "react";

/** Console (dark, desktop-first) class strings. Usable on <button>, <a> and <Link>. */
export const cbtn = {
  primary:
    "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-critical px-4 text-sm font-semibold text-white transition hover:bg-critical/85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-critical disabled:cursor-not-allowed disabled:opacity-50",
  secondary:
    "inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-console-raised px-4 text-sm font-semibold text-console-text ring-1 ring-console-border transition hover:bg-console-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-critical disabled:cursor-not-allowed disabled:opacity-50",
  success:
    "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg bg-fulfilled/15 px-3 text-sm font-semibold text-fulfilled ring-1 ring-fulfilled/40 transition hover:bg-fulfilled/25 focus-visible:outline-2 focus-visible:outline-fulfilled disabled:opacity-50",
  danger:
    "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-critical ring-1 ring-critical/40 transition hover:bg-critical/10 focus-visible:outline-2 focus-visible:outline-critical disabled:opacity-50",
  ghost:
    "inline-flex min-h-9 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium text-console-muted transition hover:bg-console-raised hover:text-console-text focus-visible:outline-2 focus-visible:outline-critical",
};

export const cinput =
  "block w-full rounded-lg border-0 bg-console-bg px-3 py-2.5 text-console-text ring-1 ring-console-border placeholder:text-console-muted/60 focus:ring-2 focus:ring-critical focus:outline-none [color-scheme:dark]";

export function Panel({
  title,
  action,
  children,
  className = "",
}: {
  title?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-xl bg-console-surface p-4 ring-1 ring-console-border sm:p-5 ${className}`}>
      {(title || action) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="text-sm font-semibold uppercase tracking-wider text-console-muted">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function ConsoleError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-lg bg-critical/10 px-3 py-2 text-sm text-critical ring-1 ring-critical/30">
      {children}
    </p>
  );
}
