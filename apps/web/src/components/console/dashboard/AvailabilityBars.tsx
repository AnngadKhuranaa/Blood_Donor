"use client";

import { COMPATIBLE_DONORS } from "@/lib/format";
import type { BloodGroup, HospitalOverview } from "@/lib/types";
import { RollingNumber } from "./RollingNumber";

/**
 * Eligible donors nearby per blood group, as bars on a shared scale. With a request selected,
 * groups that can donate to it stay bright, the rest dim, and the header says which and how many.
 */
export function AvailabilityBars({
  overview,
  recipient,
}: {
  overview: HospitalOverview | undefined;
  /** Blood group of the selected request, if any. */
  recipient: BloodGroup | null;
}) {
  if (!overview) return <BarsSkeleton />;

  const rows = overview.availability;
  const max = Math.max(1, ...rows.map((r) => r.eligible));
  const compatible = recipient ? COMPATIBLE_DONORS[recipient] : null;
  const compatibleTotal = compatible ? rows.filter((r) => compatible.includes(r.bloodGroup)).reduce((n, r) => n + r.eligible, 0) : 0;

  return (
    <section aria-labelledby="availability" className="px-4 pt-2.5 pb-3">
      <header className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="availability" className="text-[11px] text-console-muted">
          Eligible donors within {overview.nearbyRadiusKm} km, by group
        </h2>
        {recipient && compatible && (
          <p className="text-[11px] text-console-muted">
            Can give to <span className="text-console-text">{recipient}</span>: {compatible.join(", ")} ·{" "}
            <span className="font-mono text-console-text tabular-nums">{compatibleTotal}</span> eligible
          </p>
        )}
      </header>
      <ol className="grid grid-cols-4 gap-x-4 gap-y-2.5 lg:grid-cols-8">
        {rows.map((r) => {
          const dim = compatible !== null && !compatible.includes(r.bloodGroup);
          return (
            <li key={r.bloodGroup} className={`flex flex-col gap-1 transition-opacity ${dim ? "opacity-30" : ""}`}>
              <div className="flex items-baseline justify-between text-[12px]">
                <span className="font-medium text-console-text">{r.bloodGroup}</span>
                <RollingNumber value={r.eligible} className="text-console-muted" />
              </div>
              <div className="h-1.5 overflow-hidden rounded-[1px] bg-console-border" aria-hidden>
                <div
                  className="h-full bg-console-text/70 transition-[width] duration-500"
                  style={{ width: `${(r.eligible / max) * 100}%` }}
                />
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function BarsSkeleton() {
  return (
    <div aria-hidden className="animate-pulse px-4 pt-3 pb-3">
      <span className="mb-3 block h-2.5 w-52 rounded-xs bg-console-raised" />
      <div className="grid grid-cols-4 gap-x-4 gap-y-3 lg:grid-cols-8">
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex flex-col gap-1.5">
            <span className="h-2.5 w-full rounded-xs bg-console-raised" />
            <span className="h-1.5 w-full rounded-[1px] bg-console-raised" />
          </div>
        ))}
      </div>
    </div>
  );
}
