"use client";

import { formatDuration } from "@/lib/format";
import type { HospitalOverview } from "@/lib/types";
import { RollingNumber } from "./RollingNumber";

/** Four figures in one row, separated by hairlines. Nulls show "–" with the reason underneath. */
export function KpiStrip({
  overview,
  activeCount,
  escalatedCount,
}: {
  overview: HospitalOverview | undefined;
  /** From the live list, so it moves with socket events before the overview refetch lands. */
  activeCount: number | null;
  escalatedCount: number;
}) {
  if (!overview) return <KpiSkeleton />;
  const k = overview.kpis;
  const days = overview.windowDays;

  const cells = [
    {
      label: "Active requests",
      value: <RollingNumber value={activeCount ?? k.activeRequests} />,
      sub:
        escalatedCount > 0 ? (
          <span className="text-critical">{escalatedCount} need escalation</span>
        ) : (
          "none need escalation"
        ),
    },
    {
      label: `Eligible within ${overview.nearbyRadiusKm} km`,
      value: <RollingNumber value={k.eligibleNearby} />,
      sub: "all groups, eligible today",
    },
    {
      label: "Median time to first accept",
      value: <RollingNumber value={k.medianFirstAcceptSeconds} format={formatDuration} />,
      sub:
        k.firstAcceptSample > 0
          ? `${k.firstAcceptSample} request${k.firstAcceptSample === 1 ? "" : "s"}, last ${days} days`
          : `no accepts in the last ${days} days`,
    },
    {
      label: `Fulfilment rate, ${days} days`,
      value: <RollingNumber value={k.fulfilmentRate === null ? null : Math.round(k.fulfilmentRate * 100)} format={(n) => `${n}%`} />,
      sub: k.closed > 0 ? `${k.fulfilled} fulfilled, ${k.closed - k.fulfilled} expired` : "no requests fulfilled or expired yet",
    },
  ];

  return (
    <dl className="grid grid-cols-2 sm:grid-cols-4">
      {cells.map((c, i) => (
        <div
          key={c.label}
          className={`flex flex-col gap-0.5 px-4 py-2.5 ${i > 0 ? "sm:border-l" : ""} ${i % 2 === 1 ? "border-l" : ""} ${i >= 2 ? "border-t sm:border-t-0" : ""} border-console-border`}
        >
          <dt className="text-[11px] text-console-muted">{c.label}</dt>
          <dd className="text-[20px] leading-7 text-console-text">{c.value}</dd>
          <dd className="truncate text-[11px] text-console-muted">{c.sub}</dd>
        </div>
      ))}
    </dl>
  );
}

function KpiSkeleton() {
  return (
    <div aria-hidden className="grid animate-pulse grid-cols-2 sm:grid-cols-4">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className={`flex flex-col gap-2 px-4 py-3 ${i > 0 ? "sm:border-l" : ""} border-console-border`}>
          <span className="h-2.5 w-24 rounded-xs bg-console-raised" />
          <span className="h-5 w-12 rounded-xs bg-console-raised" />
          <span className="h-2 w-20 rounded-xs bg-console-raised" />
        </div>
      ))}
    </div>
  );
}
