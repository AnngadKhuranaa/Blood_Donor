"use client";

import Link from "next/link";
import { RequestCard } from "@/components/console/RequestCard";
import { StatusPill } from "@/components/console/StatusPill";
import { ConsoleError, Panel, cbtn } from "@/components/console/ui";
import { PulseDot } from "@/components/PulseDot";
import { errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { applySummary, formatDateTime } from "@/lib/format";
import { useRealtimeEvents } from "@/lib/realtime";
import type { BloodRequestView, Urgency } from "@/lib/types";
import { useLoad } from "@/lib/useLoad";

const URGENCY_RANK: Record<Urgency, number> = { CRITICAL: 0, HIGH: 1, NORMAL: 2 };

/** Escalated first, then most urgent, then soonest needed. */
const byPriority = (a: BloodRequestView, b: BloodRequestView) =>
  Number(b.needsEscalation) - Number(a.needsEscalation) ||
  URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] ||
  new Date(a.neededBy).getTime() - new Date(b.neededBy).getTime();

export function DashboardScreen() {
  const list = useLoad(() => api.staff.list());

  // The hospital room gets a summary on every change. Patch cards in place (counters animate);
  // a request we haven't seen yet (e.g. new family request) means refetch the list.
  useRealtimeEvents((e) => {
    if (e.type !== "request:update") return;
    const s = e.summary;
    if (!list.data?.some((r) => r.id === s.id)) return list.reload();
    list.update((rows) => rows.map((r) => (r.id === s.id ? applySummary(r, s) : r)));
  });

  const rows = list.data ?? [];
  const active = rows.filter((r) => r.status === "OPEN").sort(byPriority);
  const pending = rows.filter((r) => r.status === "PENDING_VERIFICATION");
  const closed = rows.filter((r) => r.status !== "OPEN" && r.status !== "PENDING_VERIFICATION").slice(0, 10);

  return (
    <>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-3 text-2xl font-semibold tracking-tight">
            Live requests
            {active.length > 0 && <PulseDot className="text-critical" label={`${active.length} live`} />}
          </h1>
          <p className="text-sm text-console-muted">
            {list.data ? `${active.length} live · updates as donors respond` : "Loading…"}
          </p>
        </div>
        <Link href="/console/new" className={cbtn.primary}>
          + New request
        </Link>
      </header>

      {list.error ? <ConsoleError>{errorMessage(list.error)}</ConsoleError> : null}

      {pending.length > 0 && (
        <Link
          href="/console/pending"
          className="flex items-center justify-between gap-3 rounded-xl bg-high/10 px-4 py-3 text-sm text-high ring-1 ring-high/40 transition hover:bg-high/15"
        >
          <span>
            <span className="font-mono font-bold">{pending.length}</span> family request
            {pending.length === 1 ? " is" : "s are"} waiting for you to confirm
          </span>
          <span aria-hidden>Review →</span>
        </Link>
      )}

      {!list.data && !list.error ? (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3" aria-hidden>
          {[0, 1].map((i) => (
            <div key={i} className="h-72 animate-pulse rounded-xl bg-console-surface" />
          ))}
        </div>
      ) : active.length === 0 ? (
        <Panel>
          <p className="font-medium">No live requests</p>
          <p className="mt-1 text-sm text-console-muted">When a patient needs blood, raise a request and compatible donors nearby are alerted in seconds.</p>
        </Panel>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
          {active.map((r) => (
            <RequestCard key={r.id} request={r} />
          ))}
        </div>
      )}

      {closed.length > 0 && (
        <Panel title="Recently closed">
          <div className="-mx-4 overflow-x-auto sm:-mx-5">
            <table className="w-full min-w-[560px] text-left text-sm">
              <thead className="text-xs text-console-muted uppercase">
                <tr className="border-b border-console-border">
                  <th className="px-4 py-2 font-medium sm:px-5">Group</th>
                  <th className="px-2 py-2 font-medium">Patient</th>
                  <th className="px-2 py-2 font-medium">Status</th>
                  <th className="px-2 py-2 font-medium">Donated</th>
                  <th className="px-4 py-2 text-right font-medium sm:px-5">Last update</th>
                </tr>
              </thead>
              <tbody>
                {closed.map((r) => (
                  <tr key={r.id} className="border-b border-console-border/60 last:border-0 hover:bg-console-raised">
                    <td className="px-4 py-2.5 font-semibold sm:px-5">
                      <Link href={`/console/requests/${r.id}`} className="hover:underline">
                        {r.bloodGroup}
                      </Link>
                    </td>
                    <td className="px-2 py-2.5 text-console-muted">{r.patientInitials}</td>
                    <td className="px-2 py-2.5">
                      <StatusPill status={r.status} />
                    </td>
                    <td className="px-2 py-2.5 font-mono">
                      {r.progress.donated}/{r.unitsNeeded}
                    </td>
                    <td className="px-4 py-2.5 text-right text-console-muted sm:px-5">{formatDateTime(r.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </>
  );
}
