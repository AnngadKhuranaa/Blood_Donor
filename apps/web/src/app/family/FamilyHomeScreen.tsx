"use client";

import Link from "next/link";
import { StatusPill } from "@/components/console/StatusPill";
import { Card, ErrorNote, btn, errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { applySummary, formatDateTime, unitsLabel } from "@/lib/format";
import { useRealtimeEvents, useRequestRooms } from "@/lib/realtime";
import type { RequestStatus } from "@/lib/types";
import { useLoad } from "@/lib/useLoad";
import { FamilyShell } from "./FamilyShell";
import { ProgressBar, confirmedText } from "./FamilyProgress";

/** Friendlier wording than the console's. */
export const FAMILY_STATUS: Record<RequestStatus, string> = {
  PENDING_VERIFICATION: "Waiting for hospital",
  OPEN: "Finding donors",
  FULFILLED: "Fulfilled",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
  REJECTED: "Not accepted",
};

const ACTIVE: RequestStatus[] = ["PENDING_VERIFICATION", "OPEN"];

export function FamilyHomeScreen() {
  const list = useLoad(api.family.list);
  const rows = list.data ?? [];

  // Family users aren't in a hospital room: follow each active request's own room.
  useRequestRooms(rows.filter((r) => ACTIVE.includes(r.status)).map((r) => r.id));
  useRealtimeEvents((e) => {
    if (e.type === "request:update") list.update((rs) => rs.map((r) => (r.id === e.summary.id ? applySummary(r, e.summary) : r)));
  });

  return (
    <FamilyShell>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Your requests</h1>
          <p className="text-ink-muted">Live updates as the hospital confirms and donors respond.</p>
        </div>
        <Link href="/family/new" className={btn.primary}>
          Raise a request
        </Link>
      </div>

      {list.error ? (
        <ErrorNote>{errorMessage(list.error)}</ErrorNote>
      ) : !list.data ? (
        <div className="h-40 animate-pulse rounded-3xl bg-white/60" aria-hidden />
      ) : rows.length === 0 ? (
        <Card>
          <p className="font-semibold">No requests yet</p>
          <p className="mt-1 text-sm text-ink-muted">
            If someone in your family needs blood, raise a request with the hospital treating them. The hospital
            confirms it, then we alert nearby donors who can help.
          </p>
        </Card>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((r) => (
            <li key={r.id}>
              <Link
                href={`/family/requests/${r.id}`}
                className="flex flex-col gap-3 rounded-3xl bg-white p-5 shadow-soft transition hover:shadow-lift focus-visible:outline-2 focus-visible:outline-blood"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <span className="flex size-12 items-center justify-center rounded-2xl bg-blood-soft text-lg font-bold text-blood">
                    {r.bloodGroup}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold">{r.hospital.name}</p>
                    <p className="text-sm text-ink-muted">
                      {unitsLabel(r.unitsNeeded)} · raised {formatDateTime(r.createdAt)}
                    </p>
                  </div>
                  <StatusPill status={r.status} tone="light" label={FAMILY_STATUS[r.status]} />
                </div>
                {r.status !== "PENDING_VERIFICATION" && r.status !== "REJECTED" && (
                  <div className="flex flex-col gap-1.5">
                    <p className="text-sm font-medium">{confirmedText(r.progress)}</p>
                    <ProgressBar p={r.progress} />
                  </div>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </FamilyShell>
  );
}
