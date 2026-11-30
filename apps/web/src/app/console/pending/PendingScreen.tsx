"use client";

import Link from "next/link";
import { useState } from "react";
import { UrgencyBadge } from "@/components/UrgencyBadge";
import { ConsoleError, Panel, cbtn, cinput } from "@/components/console/ui";
import { errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDateTime, timeAgo, timeUntil, unitsLabel } from "@/lib/format";
import { useRealtimeEvents } from "@/lib/realtime";
import type { BloodRequestView } from "@/lib/types";
import { useLoad } from "@/lib/useLoad";

/**
 * Family requests stay PENDING_VERIFICATION until staff confirm them: the hospital vouches that
 * the patient is real and admitted before any donor is alerted (stops fake/stale requests).
 */
export function PendingScreen() {
  const list = useLoad(() => api.staff.list("PENDING_VERIFICATION"));

  useRealtimeEvents((e) => {
    if (e.type === "request:update") list.reload();
  });

  return (
    <>
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Family requests</h1>
        <p className="text-sm text-console-muted">
          Call the family, check the patient is admitted here, then confirm. Donors are alerted only after you
          confirm.
        </p>
      </header>

      {list.error ? (
        <ConsoleError>{errorMessage(list.error)}</ConsoleError>
      ) : !list.data ? (
        <div className="h-40 animate-pulse rounded-xl bg-console-surface" aria-hidden />
      ) : list.data.length === 0 ? (
        <Panel>
          <p className="font-medium">Nothing waiting</p>
          <p className="mt-1 text-sm text-console-muted">New family requests appear here instantly.</p>
        </Panel>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {list.data.map((r) => (
            <PendingCard key={r.id} request={r} onDone={list.reload} />
          ))}
        </div>
      )}
    </>
  );
}

function PendingCard({ request: r, onDone }: { request: BloodRequestView; onDone: () => void }) {
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState<"confirm" | "reject" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function act(kind: "confirm" | "reject") {
    setPending(kind);
    setError(null);
    try {
      if (kind === "confirm") await api.staff.confirm(r.id);
      else await api.staff.reject(r.id, reason.trim());
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setPending(null);
    }
  }

  return (
    <article className="flex flex-col gap-4 rounded-xl bg-console-surface p-5 ring-1 ring-console-border">
      <div className="flex flex-wrap items-center gap-2">
        <UrgencyBadge urgency={r.urgency} tone="console" />
        <span className="ml-auto text-xs text-console-muted">Received {timeAgo(r.createdAt)}</span>
      </div>
      <div className="flex items-end gap-4">
        <span className="text-4xl font-bold">{r.bloodGroup}</span>
        <span className="pb-1 text-sm text-console-muted">
          Patient {r.patientInitials} · {unitsLabel(r.unitsNeeded)} · by {formatDateTime(r.neededBy)} ({timeUntil(r.neededBy)})
        </span>
      </div>
      {r.createdBy && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-console-bg/60 px-3 py-2.5 text-sm">
          <span>
            <span className="text-console-muted">Raised by </span>
            <span className="font-medium">{r.createdBy.name}</span>
          </span>
          <a href={`tel:${r.createdBy.phone.replace(/\s+/g, "")}`} className="font-mono text-high hover:underline">
            {r.createdBy.phone}
          </a>
        </div>
      )}
      {r.notes && <p className="text-sm whitespace-pre-line text-console-muted">“{r.notes}”</p>}

      {error && <ConsoleError>{error}</ConsoleError>}

      {rejecting ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void act("reject");
          }}
        >
          <label className="flex flex-col gap-1.5 text-sm font-medium">
            Reason (shown to the family)
            <textarea
              required
              minLength={3}
              maxLength={300}
              rows={2}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className={cinput}
              placeholder="e.g. Patient is not admitted at this hospital"
            />
          </label>
          <div className="flex gap-2">
            <button type="submit" disabled={pending !== null} className={cbtn.danger}>
              {pending === "reject" ? "Rejecting…" : "Reject request"}
            </button>
            <button type="button" onClick={() => setRejecting(false)} className={cbtn.ghost}>
              Back
            </button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={pending !== null} onClick={() => act("confirm")} className={cbtn.primary}>
            {pending === "confirm" ? "Confirming…" : "Confirm and alert donors"}
          </button>
          <button type="button" disabled={pending !== null} onClick={() => setRejecting(true)} className={cbtn.danger}>
            Reject
          </button>
          <Link href={`/console/requests/${r.id}`} className={cbtn.ghost}>
            Details
          </Link>
        </div>
      )}
    </article>
  );
}
