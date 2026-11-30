"use client";

import { useParams } from "next/navigation";
import { useState } from "react";
import { LeafletMap } from "@/components/LeafletMap";
import { StatusPill } from "@/components/console/StatusPill";
import { Card, ErrorNote, FullScreenLoader, btn, errorMessage } from "@/components/ui";
import { api, isApiError } from "@/lib/api";
import { formatDateTime, totalAlerted, unitsLabel } from "@/lib/format";
import { useRealtimeEvents, useRequestRooms } from "@/lib/realtime";
import type { BloodRequestView } from "@/lib/types";
import { useLoad } from "@/lib/useLoad";
import { FAMILY_STATUS } from "../../FamilyHomeScreen";
import { FamilyShell } from "../../FamilyShell";
import { ProgressBar, confirmedText } from "../../FamilyProgress";

/**
 * Live status for the family. Counts only: the family never sees who the donors are or how to
 * reach them; the hospital coordinates with donors directly.
 */
export function FamilyRequestScreen() {
  const { id } = useParams<{ id: string }>();
  const req = useLoad(() => api.family.get(id), id);

  useRequestRooms([id]);
  useRealtimeEvents((e) => {
    // Status changes can carry a rejection reason, so refetch rather than patch.
    if (e.type === "request:update" && e.summary.id === id) req.reload();
  });

  if (req.error) {
    return (
      <FamilyShell>
        <ErrorNote>
          {isApiError(req.error, "NOT_FOUND") ? "We couldn't find this request." : errorMessage(req.error)}
        </ErrorNote>
      </FamilyShell>
    );
  }
  if (!req.data) return <FullScreenLoader />;
  const r = req.data;

  return (
    <FamilyShell>
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-blood text-xl font-bold text-white">
          {r.bloodGroup}
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">
            {unitsLabel(r.unitsNeeded)} of {r.bloodGroup} for {r.patientInitials}
          </h1>
          <p className="text-sm text-ink-muted">Needed by {formatDateTime(r.neededBy)}</p>
        </div>
        <StatusPill status={r.status} tone="light" label={FAMILY_STATUS[r.status]} />
      </div>

      <Steps request={r} />
      <StatusCard request={r} />

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="flex flex-col gap-3">
          <h2 className="font-semibold">{r.hospital.name}</h2>
          <p className="text-sm text-ink-muted">{r.hospital.address}</p>
          <a href={`tel:${r.hospital.phone.replace(/\s+/g, "")}`} className={btn.secondary}>
            Call the hospital
          </a>
        </Card>
        {r.hospital.location && (
          <LeafletMap
            center={r.hospital.location}
            markers={[{ position: r.hospital.location, kind: "hospital", label: r.hospital.name }]}
            className="h-56 w-full shadow-soft md:h-full"
            label={`Map showing ${r.hospital.name}`}
          />
        )}
      </div>

      <p className="text-center text-xs text-ink-muted">
        For their safety, donors&apos; names and numbers are shared only with the hospital.
      </p>

      {(r.status === "PENDING_VERIFICATION" || r.status === "OPEN") && <CancelRequest id={r.id} onDone={req.reload} />}
    </FamilyShell>
  );
}

/** Sent -> confirmed by hospital -> covered. */
function Steps({ request: r }: { request: BloodRequestView }) {
  if (r.status === "REJECTED" || r.status === "CANCELLED" || r.status === "EXPIRED") return null;
  const reached = r.status === "PENDING_VERIFICATION" ? 1 : r.status === "OPEN" ? (r.progress.confirmed >= r.unitsNeeded ? 3 : 2) : 3;
  const steps = ["Sent to hospital", "Hospital confirmed, alerting donors", "Enough donors confirmed"];
  return (
    <ol className="grid grid-cols-3 gap-2">
      {steps.map((label, i) => {
        const done = i + 1 <= reached;
        return (
          <li key={label} aria-current={i + 1 === reached ? "step" : undefined} className="flex flex-col gap-2">
            <span className={`h-1.5 rounded-full ${done ? "bg-blood" : "bg-cream-deep"}`} aria-hidden />
            <span className={`text-xs sm:text-sm ${done ? "font-semibold text-ink" : "text-ink-muted"}`}>
              {done && <span className="sr-only">Done: </span>}
              {label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function StatusCard({ request: r }: { request: BloodRequestView }) {
  const p = r.progress;
  const alerted = totalAlerted(p);

  if (r.status === "PENDING_VERIFICATION") {
    return (
      <Card className="bg-cream-deep shadow-none">
        <p className="font-semibold">Waiting for {r.hospital.name} to confirm</p>
        <p className="mt-1 text-sm text-ink-muted">
          Staff will check the patient&apos;s details, usually with a quick call to you. Donors are alerted the moment
          they confirm, and this page updates by itself.
        </p>
      </Card>
    );
  }
  if (r.status === "REJECTED") {
    return (
      <Card>
        <p className="font-semibold">The hospital couldn&apos;t accept this request</p>
        {r.rejectionReason && <p className="mt-2 rounded-2xl bg-cream px-4 py-3 text-sm">“{r.rejectionReason}”</p>}
        <p className="mt-2 text-sm text-ink-muted">Call the hospital if you think this is a mistake, or raise a new request.</p>
      </Card>
    );
  }
  if (r.status === "CANCELLED" || r.status === "EXPIRED") {
    return (
      <Card>
        <p className="font-semibold">{r.status === "CANCELLED" ? "This request was cancelled" : "This request has expired"}</p>
        <p className="mt-1 text-sm text-ink-muted">{p.donated > 0 ? `${p.donated} donation${p.donated === 1 ? " was" : "s were"} made.` : "No more donors will be alerted."}</p>
      </Card>
    );
  }
  return (
    <Card className="flex flex-col gap-4">
      <div>
        <p className="text-xl font-semibold">{r.status === "FULFILLED" ? "Fulfilled. Thank the donors through the hospital." : confirmedText(p)}</p>
        <p className="text-sm text-ink-muted">
          {r.status === "OPEN" && (p.confirmed >= p.unitsNeeded ? "Donors are on their way." : `${alerted} nearby donor${alerted === 1 ? "" : "s"} alerted so far. The search widens automatically.`)}
        </p>
      </div>
      <ProgressBar p={p} />
      <dl className="grid grid-cols-3 gap-2 text-center">
        <Stat label="Confirmed" value={p.confirmed} />
        <Stat label="Arrived" value={p.arrived} />
        <Stat label="Donated" value={p.donated} />
      </dl>
    </Card>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl bg-cream px-2 py-3">
      <dd className="tabular text-2xl font-bold">{value}</dd>
      <dt className="text-xs text-ink-muted">{label}</dt>
    </div>
  );
}

function CancelRequest({ id, onDone }: { id: string; onDone: () => void }) {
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
    <div className="flex flex-col items-center gap-2">
      {armed ? (
        <div className="flex flex-wrap justify-center gap-2">
          <button type="button" onClick={cancel} disabled={pending} className={btn.primary}>
            {pending ? "Cancelling…" : "Yes, cancel this request"}
          </button>
          <button type="button" onClick={() => setArmed(false)} className={btn.secondary}>
            Keep it
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setArmed(true)} className={btn.ghost}>
          No longer needed? Cancel request
        </button>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}
