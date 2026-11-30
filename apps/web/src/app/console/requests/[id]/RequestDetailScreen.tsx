"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { LeafletMap, type MapMarker } from "@/components/LeafletMap";
import { UrgencyBadge } from "@/components/UrgencyBadge";
import { ActivityTimeline } from "@/components/console/ActivityTimeline";
import { AnimatedCounter } from "@/components/console/AnimatedCounter";
import { RadiusRing } from "@/components/console/RadiusRing";
import { StatusPill } from "@/components/console/StatusPill";
import { ConsoleError, Panel, cbtn } from "@/components/console/ui";
import { errorMessage } from "@/components/ui";
import { api, isApiError } from "@/lib/api";
import { formatDateTime, timeUntil, totalAlerted, unitsLabel } from "@/lib/format";
import { useRealtimeEvents } from "@/lib/realtime";
import { useLoad } from "@/lib/useLoad";
import { DonorList } from "./DonorList";

export function RequestDetailScreen() {
  const { id } = useParams<{ id: string }>();
  const req = useLoad(() => api.staff.get(id), id);

  // Counts arrive in the summary, but names and the timeline need the full (privacy-checked) view.
  useRealtimeEvents((e) => {
    if (e.type === "request:update" && e.summary.id === id) req.reload();
  });

  if (req.error) {
    return (
      <>
        <BackLink />
        <ConsoleError>
          {isApiError(req.error, "NOT_FOUND") ? "This request doesn't exist or belongs to another hospital." : errorMessage(req.error)}
        </ConsoleError>
      </>
    );
  }
  if (!req.data) return <div className="h-96 animate-pulse rounded-xl bg-console-surface" aria-hidden />;

  const r = req.data;
  const p = r.progress;
  const live = r.status === "OPEN";
  const hospitalPos = r.hospital.location ?? null;
  const markers: MapMarker[] = [];
  if (hospitalPos) markers.push({ position: hospitalPos, kind: "hospital", label: r.hospital.name });
  for (const d of r.donors) {
    if (d.location) markers.push({ position: d.location, kind: "donor", label: `${d.name} (${d.bloodGroup})` });
  }

  return (
    <>
      <BackLink />

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-5">
          <span className="text-5xl font-bold tracking-tight">{r.bloodGroup}</span>
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <UrgencyBadge urgency={r.urgency} tone="console" live={live} />
              <StatusPill status={r.status} />
              {r.source === "FAMILY" && <span className="text-xs text-console-muted">Family request</span>}
            </div>
            <p className="text-sm text-console-muted">
              Patient <span className="text-console-text">{r.patientInitials}</span> · {unitsLabel(r.unitsNeeded)} · needed by{" "}
              <span className="text-console-text">{formatDateTime(r.neededBy)}</span>
              {live && ` (${timeUntil(r.neededBy)})`}
            </p>
          </div>
        </div>
        {(r.status === "OPEN" || r.status === "PENDING_VERIFICATION") && (
          <CancelButton id={r.id} onDone={req.reload} />
        )}
      </header>

      {r.status === "PENDING_VERIFICATION" && (
        <p className="rounded-xl bg-high/10 px-4 py-3 text-sm text-high ring-1 ring-high/40">
          Waiting for your confirmation. No donors have been alerted.{" "}
          <Link href="/console/pending" className="font-semibold underline underline-offset-4">
            Review family requests
          </Link>
        </p>
      )}
      {r.status === "REJECTED" && r.rejectionReason && (
        <p className="rounded-xl bg-console-surface px-4 py-3 text-sm text-console-muted ring-1 ring-console-border">
          Rejected: {r.rejectionReason}
        </p>
      )}
      {r.needsEscalation && (
        <p className="flex items-center gap-2 rounded-xl bg-critical/15 px-4 py-3 text-sm font-semibold text-critical ring-1 ring-critical/40">
          <span aria-hidden>⚠</span> Needs escalation: the search reached {r.currentRadiusKm} km with {p.confirmed} of{" "}
          {r.unitsNeeded} donors confirmed. Consider blood banks or a broader appeal.
        </p>
      )}

      <Panel>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="grid flex-1 grid-cols-3 gap-2 text-center sm:grid-cols-5">
            <AnimatedCounter size="lg" value={totalAlerted(p)} label="Alerted" className="text-console-muted" />
            <AnimatedCounter size="lg" value={p.accepted} label="Accepted" className="text-high" />
            <AnimatedCounter size="lg" value={p.arrived} label="Arrived" />
            <AnimatedCounter size="lg" value={p.donated} label="Donated" className="text-fulfilled" />
            <AnimatedCounter size="lg" value={p.declined} label="Declined" className="text-console-muted" />
          </div>
          <div className="flex items-center gap-6">
            <div className="text-sm text-console-muted">
              <span className="font-mono text-xl font-semibold text-console-text">{p.confirmed}</span> of {r.unitsNeeded}
              <br />
              confirmed (max {p.cap})
            </div>
            <RadiusRing radiusKm={r.currentRadiusKm} live={live} />
          </div>
        </div>
      </Panel>

      <div className="grid gap-6 xl:grid-cols-[1.1fr_1fr]">
        <Panel title="Map" className="flex flex-col">
          {hospitalPos ? (
            <LeafletMap
              center={hospitalPos}
              zoom={12}
              theme="dark"
              markers={markers}
              circle={live ? { center: hospitalPos, radiusKm: r.currentRadiusKm } : undefined}
              className="h-80 w-full flex-1 xl:min-h-96"
              label={`Map of ${r.hospital.name} and donors on the way`}
            />
          ) : (
            <p className="text-sm text-console-muted">Hospital location is not set.</p>
          )}
          <p className="mt-3 flex flex-wrap gap-4 text-xs text-console-muted">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-full bg-blood ring-2 ring-white" aria-hidden /> Hospital
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2.5 rounded-full bg-fulfilled ring-2 ring-white" aria-hidden /> Donor who accepted (approx.)
            </span>
            {live && <span>Dashed ring: current search radius</span>}
          </p>
        </Panel>

        <Panel title={`Donors (${r.donors.length})`}>
          <DonorList donors={r.donors} requestStatus={r.status} notified={p.notified} onChanged={req.reload} />
        </Panel>
      </div>

      <div className="grid gap-6 xl:grid-cols-[1.1fr_1fr]">
        <Panel title="Activity">
          <ActivityTimeline events={r.activity} />
        </Panel>
        <Panel title="Details">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-console-muted">Raised</dt>
            <dd>{formatDateTime(r.createdAt)}</dd>
            {r.createdBy && (
              <>
                <dt className="text-console-muted">By</dt>
                <dd>
                  {r.createdBy.name} ·{" "}
                  <a href={`tel:${r.createdBy.phone.replace(/\s+/g, "")}`} className="font-mono text-high hover:underline">
                    {r.createdBy.phone}
                  </a>
                </dd>
              </>
            )}
            <dt className="text-console-muted">Notes</dt>
            <dd className="whitespace-pre-line">{r.notes ?? "—"}</dd>
          </dl>
        </Panel>
      </div>
    </>
  );
}

function BackLink() {
  return (
    <Link href="/console" className="text-sm text-console-muted hover:text-console-text">
      ← Live requests
    </Link>
  );
}

/** Two-step: cancelling releases every donor still waiting or on the way. */
function CancelButton({ id, onDone }: { id: string; onDone: () => void }) {
  const [armed, setArmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function cancel() {
    setPending(true);
    setError(null);
    try {
      await api.requests.cancel(id);
      onDone();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
      setArmed(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-2">
      {armed ? (
        <div className="flex gap-2">
          <button type="button" onClick={cancel} disabled={pending} className={cbtn.danger}>
            {pending ? "Cancelling…" : "Yes, cancel and release donors"}
          </button>
          <button type="button" onClick={() => setArmed(false)} className={cbtn.ghost}>
            Keep it
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setArmed(true)} className={cbtn.ghost}>
          Cancel request
        </button>
      )}
      {error && <ConsoleError>{error}</ConsoleError>}
    </div>
  );
}
