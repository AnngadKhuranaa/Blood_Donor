import Link from "next/link";
import { formatTime, timeUntil, totalAlerted, unitsLabel } from "@/lib/format";
import type { BloodRequestView, Urgency } from "@/lib/types";
import { UrgencyBadge } from "../UrgencyBadge";
import { AnimatedCounter } from "./AnimatedCounter";
import { RadiusRing } from "./RadiusRing";
import { StatusPill } from "./StatusPill";

const EDGE: Record<Urgency, string> = {
  CRITICAL: "border-l-critical",
  HIGH: "border-l-high",
  NORMAL: "border-l-normal",
};

/** Live dashboard card: one active request with counters, radius and escalation. */
export function RequestCard({ request: r }: { request: BloodRequestView }) {
  const p = r.progress;
  const live = r.status === "OPEN";
  const confirmedPct = Math.min(100, (p.confirmed / p.unitsNeeded) * 100);
  const donatedPct = Math.min(100, (p.donated / p.unitsNeeded) * 100);

  return (
    <Link
      href={`/console/requests/${r.id}`}
      className={`group flex flex-col gap-4 rounded-xl border-l-4 bg-console-surface p-4 ring-1 ring-console-border transition hover:bg-console-raised focus-visible:outline-2 focus-visible:outline-critical sm:p-5 ${EDGE[r.urgency]} ${
        r.needsEscalation ? "ring-critical/60" : ""
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <UrgencyBadge urgency={r.urgency} tone="console" live={live} />
        {!live && <StatusPill status={r.status} />}
        {r.source === "FAMILY" && (
          <span className="rounded-full px-2 py-0.5 text-xs font-medium text-console-muted ring-1 ring-console-border">
            Family request
          </span>
        )}
        <span className="ml-auto text-xs text-console-muted">Raised {formatTime(r.createdAt)}</span>
      </div>

      {r.needsEscalation && (
        <p className="flex items-center gap-2 rounded-lg bg-critical/15 px-3 py-2 text-sm font-semibold text-critical ring-1 ring-critical/40">
          <span aria-hidden>⚠</span> Needs escalation: max radius reached with too few donors
        </p>
      )}

      <div className="flex items-end justify-between gap-4">
        <div>
          <div className="text-4xl font-bold tracking-tight text-console-text">{r.bloodGroup}</div>
          <div className="mt-1 text-sm text-console-muted">
            Patient {r.patientInitials} · {unitsLabel(r.unitsNeeded)} · needed {timeUntil(r.neededBy)}
          </div>
        </div>
        <RadiusRing radiusKm={r.currentRadiusKm} live={live} />
      </div>

      <div className="grid grid-cols-4 gap-1 rounded-lg bg-console-bg/60 p-1 text-center">
        <AnimatedCounter value={totalAlerted(p)} label="Alerted" className="text-console-muted" />
        <AnimatedCounter value={p.accepted} label="Accepted" className="text-high" />
        <AnimatedCounter value={p.arrived} label="Arrived" className="text-console-text" />
        <AnimatedCounter value={p.donated} label="Donated" className="text-fulfilled" />
      </div>

      <div>
        <div className="mb-1.5 flex justify-between text-xs text-console-muted">
          <span>
            <span className="font-mono font-semibold text-console-text">{p.confirmed}</span> of {p.unitsNeeded} donors
            confirmed
          </span>
          <span>
            <span className="font-mono font-semibold text-fulfilled">{p.donated}</span>/{p.unitsNeeded} donated
          </span>
        </div>
        <div className="relative h-1.5 overflow-hidden rounded-full bg-console-border" aria-hidden>
          <div className="absolute inset-y-0 left-0 bg-high/60 transition-[width] duration-700" style={{ width: `${confirmedPct}%` }} />
          <div className="absolute inset-y-0 left-0 bg-fulfilled transition-[width] duration-700" style={{ width: `${donatedPct}%` }} />
        </div>
      </div>
    </Link>
  );
}
