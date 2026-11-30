"use client";

import { useState } from "react";
import { ConsoleError, cbtn } from "@/components/console/ui";
import { errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { RESPONSE_STATUS_LABEL, formatTime } from "@/lib/format";
import type { CommittedDonor, RequestStatus, ResponseStatus } from "@/lib/types";

const STATUS_STYLE: Partial<Record<ResponseStatus, string>> = {
  ACCEPTED: "bg-high/15 text-high ring-high/40",
  ARRIVED: "bg-console-text/10 text-console-text ring-console-text/30",
  DONATED: "bg-fulfilled/15 text-fulfilled ring-fulfilled/40",
  NO_SHOW: "bg-normal/10 text-console-muted ring-console-border",
  CANCELLED_BY_SYSTEM: "bg-normal/10 text-console-muted ring-console-border",
};

type StaffAction = "ARRIVED" | "DONATED" | "NO_SHOW";

/** What staff can record next, by the donor's current status (mirrors the API's transitions). */
const NEXT: Partial<Record<ResponseStatus, StaffAction[]>> = {
  ACCEPTED: ["ARRIVED", "NO_SHOW"],
  ARRIVED: ["DONATED", "NO_SHOW"],
};

const ACTION_LABEL: Record<StaffAction, string> = { ARRIVED: "Arrived", DONATED: "Donated", NO_SHOW: "No-show" };

/** Only donors who accepted are listed: the others are counts (privacy by design). */
export function DonorList({
  donors,
  requestStatus,
  notified,
  onChanged,
}: {
  donors: CommittedDonor[];
  requestStatus: RequestStatus;
  notified: number;
  onChanged: () => void;
}) {
  if (donors.length === 0) {
    return (
      <p className="text-sm text-console-muted">
        {requestStatus === "OPEN"
          ? `No donor has accepted yet. ${notified} alerted and deciding; names and phone numbers appear here as soon as someone accepts.`
          : "No donor accepted this request."}
      </p>
    );
  }
  // The hospital can still record outcomes once FULFILLED (buffer donor may arrive late).
  const recordable = requestStatus === "OPEN" || requestStatus === "FULFILLED";
  return (
    <ul className="-my-3 divide-y divide-console-border">
      {donors.map((d) => (
        <DonorRow key={d.responseId} donor={d} actions={recordable ? (NEXT[d.status] ?? []) : []} onChanged={onChanged} />
      ))}
    </ul>
  );
}

function DonorRow({ donor: d, actions, onChanged }: { donor: CommittedDonor; actions: StaffAction[]; onChanged: () => void }) {
  const [pending, setPending] = useState<StaffAction | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function record(status: StaffAction) {
    setPending(status);
    setError(null);
    try {
      await api.staff.setResponseStatus(d.responseId, status);
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(null);
    }
  }

  return (
    <li className="flex flex-col gap-3 py-3 sm:flex-row sm:items-center">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-console-raised text-sm font-bold">
          {d.bloodGroup}
        </span>
        <div className="min-w-0">
          <p className="truncate font-medium">{d.name}</p>
          <p className="text-xs text-console-muted">
            <a href={`tel:${d.phone.replace(/\s+/g, "")}`} className="font-mono text-console-text hover:underline">
              {d.phone}
            </a>
            {d.distanceKm != null && ` · ${d.distanceKm} km away`}
            {d.respondedAt && ` · accepted ${formatTime(d.respondedAt)}`}
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${STATUS_STYLE[d.status] ?? ""}`}>
          {RESPONSE_STATUS_LABEL[d.status]}
        </span>
        {actions.map((a) => (
          <button
            key={a}
            type="button"
            disabled={pending !== null}
            onClick={() => record(a)}
            className={a === "NO_SHOW" ? cbtn.ghost : cbtn.success}
          >
            {pending === a ? "Saving…" : ACTION_LABEL[a]}
          </button>
        ))}
      </div>
      {error && (
        <div className="sm:basis-full">
          <ConsoleError>{error}</ConsoleError>
        </div>
      )}
    </li>
  );
}
