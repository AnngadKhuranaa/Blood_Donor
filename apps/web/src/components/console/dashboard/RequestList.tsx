"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import { RADIUS_LADDER_KM, formatDateTime, formatElapsed, timeAgo, timeUntil, totalAlerted, unitsLabel } from "@/lib/format";
import type { BloodRequestView, Urgency } from "@/lib/types";
import { RollingNumber } from "./RollingNumber";

const STRIPE: Record<Urgency, string> = {
  CRITICAL: "border-l-critical",
  HIGH: "border-l-high",
  NORMAL: "border-l-normal/60",
};
const URGENCY_TEXT: Record<Urgency, { label: string; className: string }> = {
  CRITICAL: { label: "Critical", className: "text-critical" },
  HIGH: { label: "High", className: "text-high" },
  NORMAL: { label: "Normal", className: "text-console-muted" },
};

/** group | urgency | confirmed | radius | age | flag */
const COLS = "grid grid-cols-[40px_60px_minmax(0,1fr)_48px_56px_64px] items-center gap-x-2";

export function RequestList({
  requests,
  loading,
  selectedId,
  onSelect,
  now,
  pendingCount,
  closed,
  className = "",
}: {
  requests: BloodRequestView[];
  loading: boolean;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  now: number;
  pendingCount: number;
  /** Most recently closed first: a short list under the active rows, and the "All clear" time. */
  closed: BloodRequestView[];
  className?: string;
}) {
  return (
    <section aria-labelledby="active-requests" className={`flex flex-col ${className}`}>
      <header className="flex h-9 shrink-0 items-center justify-between border-b border-console-border px-3">
        <h2 id="active-requests" className="text-[12px] font-medium text-console-text">
          Active requests{" "}
          {!loading && <span className="font-mono text-console-muted tabular-nums">{requests.length}</span>}
        </h2>
        <span className="text-[11px] text-console-muted">Escalated, then urgency, then deadline</span>
      </header>

      {pendingCount > 0 && (
        <Link
          href="/console/pending"
          className="flex h-9 shrink-0 items-center justify-between border-b border-console-border px-3 text-[12px] text-high hover:bg-console-surface"
        >
          <span>
            <span className="font-mono tabular-nums">{pendingCount}</span> family request{pendingCount === 1 ? "" : "s"} waiting
            for confirmation
          </span>
          <span className="text-console-muted">Review</span>
        </Link>
      )}

      {loading ? (
        <RowsSkeleton />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {requests.length === 0 ? (
            <AllClear lastClosedAt={closed[0]?.updatedAt ?? null} now={now} />
          ) : (
            <>
              <div
                className={`${COLS} sticky top-0 z-10 h-7 border-b border-console-border bg-console-bg pr-3 pl-3.5 text-[11px] text-console-muted`}
                aria-hidden
              >
                <span>Group</span>
                <span>Urgency</span>
                <span>Confirmed</span>
                <span className="text-right">Radius</span>
                <span className="text-right">Age</span>
                <span />
              </div>
              <ul>
                <AnimatePresence initial={false}>
                  {requests.map((r) => (
                    <motion.li
                      key={r.id}
                      layout="position"
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0 }}
                      transition={{ duration: 0.2, ease: "easeOut" }}
                      className="border-b border-console-border"
                    >
                      <Row request={r} selected={r.id === selectedId} onSelect={onSelect} now={now} />
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            </>
          )}
          {closed.length > 0 && <RecentlyClosed requests={closed} now={now} />}
        </div>
      )}
    </section>
  );
}

const CLOSED_LABEL: Partial<Record<BloodRequestView["status"], { label: string; className: string }>> = {
  FULFILLED: { label: "Fulfilled", className: "text-fulfilled" },
  EXPIRED: { label: "Expired", className: "text-critical" },
  CANCELLED: { label: "Cancelled", className: "text-console-muted" },
  REJECTED: { label: "Rejected", className: "text-console-muted" },
};

/** Compact, muted rows so closed requests (and their detail pages) stay one click away. */
function RecentlyClosed({ requests, now }: { requests: BloodRequestView[]; now: number }) {
  return (
    <section aria-labelledby="recently-closed" className="mt-4">
      <h3 id="recently-closed" className="flex h-7 items-center border-y border-console-border px-3 text-[11px] text-console-muted">
        Recently closed
      </h3>
      <ul>
        {requests.map((r) => {
          const status = CLOSED_LABEL[r.status];
          return (
            <li key={r.id} className="border-b border-console-border/70">
              <Link
                href={`/console/requests/${r.id}`}
                className="grid h-8 grid-cols-[40px_80px_minmax(0,1fr)_auto] items-center gap-x-2 px-3 text-[12px] hover:bg-console-surface"
              >
                <span className="font-medium text-console-muted">{r.bloodGroup}</span>
                <span className={status?.className}>{status?.label ?? r.status}</span>
                <span className="font-mono text-console-muted tabular-nums">
                  {r.progress.donated}/{r.unitsNeeded} donated
                </span>
                <span className="text-console-muted">{timeAgo(r.updatedAt, now)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Row({
  request: r,
  selected,
  onSelect,
  now,
}: {
  request: BloodRequestView;
  selected: boolean;
  onSelect: (id: string | null) => void;
  now: number;
}) {
  const p = r.progress;
  const urgency = URGENCY_TEXT[r.urgency];
  const confirmedPct = Math.min(100, (p.confirmed / r.unitsNeeded) * 100);
  const donatedPct = Math.min(100, (p.donated / r.unitsNeeded) * 100);

  return (
    <div className={`border-l-2 ${STRIPE[r.urgency]} ${selected ? "bg-console-surface" : ""}`}>
      <button
        type="button"
        aria-expanded={selected}
        aria-label={`${r.bloodGroup}, ${urgency.label} urgency, ${p.confirmed} of ${r.unitsNeeded} confirmed${r.needsEscalation ? ", needs escalation" : ""}`}
        onClick={() => onSelect(selected ? null : r.id)}
        className={`${COLS} h-10 w-full pr-3 pl-3 text-left transition-colors hover:bg-console-surface focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-console-muted`}
      >
        <span className="text-[15px] font-semibold tracking-tight text-console-text">{r.bloodGroup}</span>
        <span className={`text-[11px] font-medium tracking-wide uppercase ${urgency.className}`}>{urgency.label}</span>
        <span className="flex items-center gap-2.5">
          <span className="w-9 text-[13px] text-console-text">
            <RollingNumber value={p.confirmed} />
            <span className="font-mono text-console-muted">/{r.unitsNeeded}</span>
          </span>
          <span className="relative h-1 w-full max-w-24 overflow-hidden rounded-[1px] bg-console-border" aria-hidden>
            <span className="absolute inset-y-0 left-0 bg-console-text/60 transition-[width] duration-500" style={{ width: `${confirmedPct}%` }} />
            <span className="absolute inset-y-0 left-0 bg-fulfilled transition-[width] duration-500" style={{ width: `${donatedPct}%` }} />
          </span>
        </span>
        <span className="text-right font-mono text-[12px] text-console-muted tabular-nums">{r.currentRadiusKm} km</span>
        <span className="text-right font-mono text-[12px] text-console-muted tabular-nums">{formatElapsed(r.createdAt, now)}</span>
        <span className="flex justify-end">
          {r.needsEscalation ? (
            <span className="rounded-[3px] border border-critical/50 px-1 text-[10px] leading-4 font-medium tracking-wide text-critical uppercase">
              Escalate
            </span>
          ) : r.source === "FAMILY" ? (
            <span className="text-[10px] tracking-wide text-console-muted uppercase">Family</span>
          ) : null}
        </span>
      </button>

      {selected && <RowDetail request={r} now={now} />}
    </div>
  );
}

function RowDetail({ request: r, now }: { request: BloodRequestView; now: number }) {
  const p = r.progress;
  const step = RADIUS_LADDER_KM.findIndex((km) => km >= r.currentRadiusKm);
  const current = step === -1 ? RADIUS_LADDER_KM.length - 1 : step;
  const counts = [
    { label: "Alerted", value: totalAlerted(p), className: "text-console-text" },
    { label: "Accepted", value: p.accepted, className: "text-high" },
    { label: "Arrived", value: p.arrived, className: "text-console-text" },
    { label: "Donated", value: p.donated, className: "text-fulfilled" },
    { label: "Declined", value: p.declined, className: "text-console-muted" },
  ];

  return (
    <div className="flex flex-col gap-3 px-3 pt-1 pb-3 text-[12px]">
      <p className="text-console-muted">
        Patient <span className="text-console-text">{r.patientInitials}</span> · {unitsLabel(r.unitsNeeded)} · needed by{" "}
        <span className="text-console-text">{formatDateTime(r.neededBy)}</span> ({timeUntil(r.neededBy, now)})
        {r.source === "FAMILY" && " · raised by family"}
      </p>

      <dl className="grid grid-cols-5 border-y border-console-border py-2">
        {counts.map((c) => (
          <div key={c.label} className="flex flex-col gap-0.5">
            <dt className="text-[11px] text-console-muted">{c.label}</dt>
            <dd className={`text-[15px] ${c.className}`}>
              <RollingNumber value={c.value} />
            </dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 font-mono tabular-nums" aria-label={`Search radius ${r.currentRadiusKm} km, step ${current + 1} of ${RADIUS_LADDER_KM.length}`}>
          <span className="mr-1 font-sans text-console-muted">Search</span>
          {RADIUS_LADDER_KM.map((km, i) => (
            <span key={km} className={i === current ? "text-console-text" : i < current ? "text-console-muted" : "text-console-muted/40"}>
              {km}
              {i < RADIUS_LADDER_KM.length - 1 && <span className="ml-1.5 text-console-muted/40">›</span>}
            </span>
          ))}
          <span className="font-sans text-console-muted">km</span>
        </p>
        <Link href={`/console/requests/${r.id}`} className="text-console-text underline decoration-console-border underline-offset-4 hover:decoration-console-text">
          Open request
        </Link>
      </div>

      {r.needsEscalation && (
        <p className="text-critical">
          Escalate: the search reached {r.currentRadiusKm} km with {p.confirmed} of {r.unitsNeeded} confirmed. Consider blood banks or a
          broader appeal.
        </p>
      )}
    </div>
  );
}

function AllClear({ lastClosedAt, now }: { lastClosedAt: string | null; now: number }) {
  return (
    <div className="flex flex-col gap-1 px-3 py-5">
      <p className="text-[15px] font-medium text-console-text">All clear</p>
      <p className="text-[12px] text-console-muted">
        No active requests.{lastClosedAt ? ` Last request closed ${timeAgo(lastClosedAt, now)}.` : ""} Donor availability and the last 7
        days are below.
      </p>
    </div>
  );
}

function RowsSkeleton() {
  return (
    <ul aria-hidden className="animate-pulse">
      {[0, 1, 2, 3].map((i) => (
        <li key={i} className={`${COLS} h-10 border-b border-console-border px-3`}>
          <span className="h-3.5 w-7 rounded-xs bg-console-raised" />
          <span className="h-2.5 w-12 rounded-xs bg-console-raised" />
          <span className="h-2.5 w-24 rounded-xs bg-console-raised" />
          <span className="ml-auto h-2.5 w-8 rounded-xs bg-console-raised" />
          <span className="ml-auto h-2.5 w-8 rounded-xs bg-console-raised" />
          <span />
        </li>
      ))}
    </ul>
  );
}
