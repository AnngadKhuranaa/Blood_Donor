"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useUser } from "@/components/RoleGate";
import { ActivityTicker, type TickerItem, type TickerTone } from "@/components/console/dashboard/ActivityTicker";
import { AvailabilityBars } from "@/components/console/dashboard/AvailabilityBars";
import { ConsoleMap, type MapDonor, type MapRequest } from "@/components/console/dashboard/ConsoleMap";
import { KpiStrip } from "@/components/console/dashboard/KpiStrip";
import { RequestList } from "@/components/console/dashboard/RequestList";
import { errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { activityText, applySummary } from "@/lib/format";
import { useRealtimeConnectionEvents, useRealtimeEvents } from "@/lib/realtime";
import type { ActivityEvent, BloodRequestView, RequestStatus, StaffRequestDetail, Urgency } from "@/lib/types";
import { useLoad } from "@/lib/useLoad";
import { useNow } from "@/lib/useNow";

const URGENCY_RANK: Record<Urgency, number> = { CRITICAL: 0, HIGH: 1, NORMAL: 2 };
const CLOSED: readonly RequestStatus[] = ["FULFILLED", "CANCELLED", "EXPIRED", "REJECTED"];
const DAY_MS = 24 * 60 * 60 * 1000;
/** Socket bursts (several donors accepting at once) refetch the overview once. */
const OVERVIEW_DEBOUNCE_MS = 1500;

/** Escalated first, then most urgent, then soonest needed. */
const byPriority = (a: BloodRequestView, b: BloodRequestView) =>
  Number(b.needsEscalation) - Number(a.needsEscalation) ||
  URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] ||
  new Date(a.neededBy).getTime() - new Date(b.neededBy).getTime();

/** Requests whose detail (donors on the map, activity) the dashboard keeps: live + closed today. */
function trackedIds(rows: BloodRequestView[], now: number): string[] {
  const closedToday = rows
    .filter((r) => CLOSED.includes(r.status) && now - new Date(r.updatedAt).getTime() < DAY_MS)
    .slice(0, 5);
  return [...rows.filter((r) => r.status === "OPEN"), ...closedToday].map((r) => r.id);
}

function toneOf(e: ActivityEvent): TickerTone {
  switch (e.type) {
    case "ACCEPTED":
      return "on-the-way";
    case "ARRIVED":
      return "arrived";
    case "DONATED":
      return "donated";
    case "NO_SHOW":
      return "lost";
    case "CLOSED":
      return e.status === "FULFILLED" ? "donated" : e.status === "EXPIRED" ? "lost" : "neutral";
    default:
      return "neutral";
  }
}

/**
 * Hospital console dashboard. Data:
 *   GET /hospital/requests        list + live counts, patched in place by socket summaries
 *   GET /hospital/overview        KPIs + availability, refetched (debounced) on socket events
 *   GET /hospital/donor-density   heatmap, loaded once
 *   GET /requests/:id             per tracked request: accepted donors (map) and activity (ticker),
 *                                 refetched when that request's socket summary arrives
 */
export function DashboardScreen() {
  const user = useUser();
  const router = useRouter();
  const list = useLoad(() => api.staff.list());
  const overview = useLoad(api.staff.overview);
  const density = useLoad(api.staff.density);
  const [details, setDetails] = useState<Record<string, StaffRequestDetail>>({});
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [systemEvents, setSystemEvents] = useState<TickerItem[]>([]);
  const now = useNow(15_000);

  const requested = useRef(new Set<string>());
  const overviewTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wasDisconnected = useRef(false);
  const reloadOverview = overview.reload;

  const fetchDetail = useCallback((id: string) => {
    requested.current.add(id);
    api.staff.get(id).then(
      (d) => setDetails((prev) => ({ ...prev, [id]: d })),
      () => undefined, // the row still shows; its map pins and activity just stay stale
    );
  }, []);

  // Load details for every tracked request we haven't asked for yet (first load, new requests).
  const rows = list.data;
  useEffect(() => {
    if (!rows) return;
    for (const id of trackedIds(rows, Date.now())) if (!requested.current.has(id)) fetchDetail(id);
  }, [rows, fetchDetail]);

  useEffect(() => () => clearTimeout(overviewTimer.current), []);

  useRealtimeEvents((e) => {
    if (e.type !== "request:update") return;
    const s = e.summary;
    if (list.data?.some((r) => r.id === s.id)) list.update((all) => all.map((r) => (r.id === s.id ? applySummary(r, s) : r)));
    else list.reload();
    fetchDetail(s.id);
    clearTimeout(overviewTimer.current);
    overviewTimer.current = setTimeout(reloadOverview, OVERVIEW_DEBOUNCE_MS);
  });

  // Events missed while offline are not replayed: on reconnect, refetch everything.
  useRealtimeConnectionEvents((connected) => {
    const at = new Date().toISOString();
    const note = (text: string): TickerItem => ({ key: `system-${at}`, at, requestId: null, bloodGroup: null, text, tone: "system" });
    if (!connected) {
      wasDisconnected.current = true;
      setSystemEvents((prev) => [note("Connection lost, reconnecting"), ...prev].slice(0, 10));
      return;
    }
    if (!wasDisconnected.current) return;
    wasDisconnected.current = false;
    setSystemEvents((prev) => [note("Reconnected, data refreshed"), ...prev].slice(0, 10));
    list.reload();
    overview.reload();
    for (const id of requested.current) fetchDetail(id);
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) {
        setSelectedId(null);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const all = useMemo(() => rows ?? [], [rows]);
  const active = useMemo(() => all.filter((r) => r.status === "OPEN").sort(byPriority), [all]);
  const closedRecent = useMemo(
    () => all.filter((r) => CLOSED.includes(r.status)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5),
    [all],
  );
  const pendingCount = all.filter((r) => r.status === "PENDING_VERIFICATION").length;
  const selected = active.find((r) => r.id === selectedId) ?? null;

  const mapRequests: MapRequest[] = active.map((r) => ({
    id: r.id,
    bloodGroup: r.bloodGroup,
    urgency: r.urgency,
    radiusKm: r.currentRadiusKm,
  }));
  const mapDonors: MapDonor[] = active.flatMap((r) =>
    (details[r.id]?.donors ?? []).flatMap((d): MapDonor[] => {
      if (!d.location || (d.status !== "ACCEPTED" && d.status !== "ARRIVED")) return [];
      const status = d.status === "ARRIVED" ? "ARRIVED" : "ON_THE_WAY";
      const where = status === "ARRIVED" ? "arrived" : d.distanceKm !== null ? `on the way, ${d.distanceKm} km out` : "on the way";
      return [{ key: d.responseId, requestId: r.id, location: d.location, status, label: `${d.name} · ${d.bloodGroup} for ${r.bloodGroup} · ${where}` }];
    }),
  );

  const ticker = useMemo(() => {
    const items: TickerItem[] = [...systemEvents];
    const seen = new Set<string>();
    for (const d of Object.values(details)) {
      for (const e of d.activity) {
        if (now - new Date(e.at).getTime() > DAY_MS) continue;
        let key = `${d.id}:${e.type}:${e.at}:${e.donorName ?? e.count ?? ""}`;
        while (seen.has(key)) key += "+";
        seen.add(key);
        items.push({ key, at: e.at, requestId: d.id, bloodGroup: d.bloodGroup, text: activityText(e), tone: toneOf(e) });
      }
    }
    return items.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 60);
  }, [details, systemEvents, now]);

  const selectFromTicker = (id: string) => {
    if (active.some((r) => r.id === id)) setSelectedId(id);
    else router.push(`/console/requests/${id}`);
  };

  const loadError = list.error ?? overview.error;
  const hospitalLocation = overview.data?.hospital.location ?? null;

  return (
    <>
      {loadError ? (
        <p role="alert" className="border-b border-console-border px-4 py-2 text-[12px] text-critical">
          Some dashboard data couldn&apos;t load: {errorMessage(loadError)}
        </p>
      ) : null}

      {/* Desktop: two columns at viewport height. Below lg, `contents` flattens both columns so
          the order classes stack map, requests, metrics, activity. */}
      <div className="flex flex-col lg:grid lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,65fr)_minmax(0,35fr)]">
        <div className="contents lg:flex lg:min-h-0 lg:flex-col lg:border-r lg:border-console-border">
          <div className="relative order-1 h-[45vh] min-h-72 bg-console-surface lg:order-none lg:h-auto lg:min-h-0 lg:flex-1">
            {overview.data ? (
              <ConsoleMap
                hospital={hospitalLocation ? { name: user.hospital?.name ?? "Hospital", location: hospitalLocation } : null}
                density={density.data ?? null}
                requests={mapRequests}
                donors={mapDonors}
                selectedId={selected?.id ?? null}
              />
            ) : (
              <div aria-hidden className="absolute inset-0 animate-pulse bg-console-surface" />
            )}
          </div>
          <div className="order-3 border-t border-console-border lg:order-none">
            <KpiStrip
              overview={overview.data}
              activeCount={rows ? active.length : null}
              escalatedCount={active.filter((r) => r.needsEscalation).length}
            />
            <div className="border-t border-console-border">
              <AvailabilityBars overview={overview.data} recipient={selected?.bloodGroup ?? null} />
            </div>
          </div>
        </div>

        <div className="contents lg:flex lg:min-h-0 lg:flex-col">
          <RequestList
            className="order-2 border-t border-console-border lg:order-none lg:min-h-0 lg:flex-1 lg:border-t-0"
            requests={active}
            closed={closedRecent}
            loading={!rows && !list.error}
            selectedId={selected?.id ?? null}
            onSelect={setSelectedId}
            now={now}
            pendingCount={pendingCount}
          />
          <ActivityTicker
            className="order-4 h-80 shrink-0 border-t border-console-border lg:order-none lg:h-[280px]"
            items={ticker}
            loading={!rows && !list.error}
            onSelect={selectFromTicker}
          />
        </div>
      </div>
    </>
  );
}
