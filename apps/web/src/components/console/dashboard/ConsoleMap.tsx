"use client";

import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { BloodGroup, DonorDensity, LatLng, Urgency } from "@/lib/types";

export interface MapRequest {
  id: string;
  bloodGroup: BloodGroup;
  urgency: Urgency;
  radiusKm: number;
}

/** A donor who accepted. Location is the API's ~100 m approximation, never sent before accepting. */
export interface MapDonor {
  key: string;
  requestId: string;
  label: string;
  location: LatLng;
  status: "ON_THE_WAY" | "ARRIVED";
}

/** Urgency colours from globals.css (Leaflet paths take literal colours, not CSS variables). */
const URGENCY_STROKE: Record<Urgency, string> = { CRITICAL: "#e5484d", HIGH: "#f5a524", NORMAL: "#8b98a9" };
const DENSITY_FILL = "#e6ebf1";
const MOVE_MS = 1200;

interface MapState {
  L: typeof Leaflet;
  map: Leaflet.Map;
  density: Leaflet.LayerGroup;
  rings: Leaflet.LayerGroup;
  lines: Leaflet.LayerGroup;
  pins: Leaflet.LayerGroup;
  donors: Map<string, Leaflet.Marker>;
}

/**
 * The console's hero map. Leaflet on greyscale dark OSM tiles, with four layers, bottom to top:
 *   density  eligible donors per grid cell, greyscale by count (aggregated server-side)
 *   rings    one search radius per active request, stroke = urgency; the selected one solid
 *   lines    selected request: donor -> hospital, for donors on the way
 *   pins     hospital + accepted donors
 * Donor markers persist by key, so a status change can move one: when staff mark a donor arrived,
 * the marker slides from its approximate start to the hospital. There is no live GPS in Pulse.
 */
export function ConsoleMap({
  hospital,
  density,
  requests,
  donors,
  selectedId,
}: {
  hospital: { name: string; location: LatLng } | null;
  density: DonorDensity | null;
  requests: MapRequest[];
  donors: MapDonor[];
  selectedId: string | null;
}) {
  const el = useRef<HTMLDivElement>(null);
  const state = useRef<MapState | null>(null);
  const [ready, setReady] = useState(false);
  const centre = hospital?.location ?? null;
  const hasCentre = centre !== null;

  // Create the map once there's a hospital to centre on. Leaflet needs `window`: load it here.
  useEffect(() => {
    if (!hasCentre) return;
    let cancelled = false;
    void import("leaflet").then(({ default: L }) => {
      if (cancelled || !el.current || !centre) return;
      const map = L.map(el.current, {
        center: [centre.lat, centre.lng],
        zoom: 11,
        zoomControl: false,
        attributionControl: false,
        // The dashboard doesn't scroll on desktop, so the wheel can zoom; on tablets the page scrolls.
        scrollWheelZoom: window.matchMedia("(min-width: 1024px)").matches,
      });
      L.control.zoom({ position: "topright" }).addTo(map);
      L.control.attribution({ position: "bottomright", prefix: false }).addTo(map);
      // Standard OSM tiles, turned dark and grey by CSS (.leaflet-console in globals.css): no API
      // key and no extra provider, and the base map carries no colour that could read as status.
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      // Density under the vector overlay pane (400), so rings stay crisp on top.
      map.createPane("density").style.zIndex = "350";

      state.current = {
        L,
        map,
        density: L.layerGroup().addTo(map),
        rings: L.layerGroup().addTo(map),
        lines: L.layerGroup().addTo(map),
        pins: L.layerGroup().addTo(map),
        donors: new Map(),
      };
      setReady(true);
    });
    const resize = new ResizeObserver(() => state.current?.map.invalidateSize());
    if (el.current) resize.observe(el.current);
    return () => {
      cancelled = true;
      resize.disconnect();
      state.current?.map.remove();
      state.current = null;
      setReady(false);
    };
    // centre is read once at creation; later moves are handled by the focus effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasCentre]);

  // Density grid.
  const densityKey = JSON.stringify(density);
  useEffect(() => {
    const s = state.current;
    if (!ready || !s) return;
    s.density.clearLayers();
    const d = JSON.parse(densityKey) as DonorDensity | null;
    if (!d || d.cells.length === 0) return;
    const max = Math.max(...d.cells.map((c) => c.count));
    const half = d.cellDeg / 2;
    for (const c of d.cells) {
      s.L.rectangle(
        [
          [c.lat - half, c.lng - half],
          [c.lat + half, c.lng + half],
        ],
        { pane: "density", stroke: false, fillColor: DENSITY_FILL, fillOpacity: 0.04 + 0.26 * (c.count / max) },
      )
        .bindTooltip(`${c.count} eligible donors in this cell`, { sticky: true, direction: "top" })
        .addTo(s.density);
    }
  }, [ready, densityKey]);

  // Hospital pin + search rings.
  const ringsKey = JSON.stringify({ requests, selectedId, centre, name: hospital?.name });
  useEffect(() => {
    const s = state.current;
    if (!ready || !s || !centre) return;
    s.rings.clearLayers();
    for (const r of requests) {
      const selected = r.id === selectedId;
      s.L.circle([centre.lat, centre.lng], {
        radius: r.radiusKm * 1000,
        color: URGENCY_STROKE[r.urgency],
        weight: selected ? 1.5 : 1,
        opacity: selected ? 0.95 : selectedId ? 0.2 : 0.55,
        dashArray: selected ? undefined : "3 5",
        fill: false,
        interactive: false,
      }).addTo(s.rings);
    }
    s.L.marker([centre.lat, centre.lng], {
      title: hospital?.name,
      alt: hospital?.name ?? "Hospital",
      keyboard: false,
      zIndexOffset: 1000,
      icon: s.L.divIcon({ className: "cmap-hospital", iconSize: [12, 12] }),
    })
      .bindTooltip(hospital?.name ?? "Hospital", { direction: "top", offset: [0, -6] })
      .addTo(s.rings);
    // ringsKey captures every input above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, ringsKey]);

  // Accepted donors: persistent markers that move on status change.
  const donorsKey = JSON.stringify({ donors, selectedId, centre });
  useEffect(() => {
    const s = state.current;
    if (!ready || !s || !centre) return;
    const seen = new Set<string>();
    s.lines.clearLayers();

    for (const d of donors) {
      seen.add(d.key);
      const target: [number, number] =
        d.status === "ARRIVED" ? [centre.lat, centre.lng] : [d.location.lat, d.location.lng];
      const dim = selectedId !== null && d.requestId !== selectedId;
      let marker = s.donors.get(d.key);

      if (!marker) {
        marker = s.L.marker(target, {
          title: d.label,
          alt: d.label,
          keyboard: false,
          icon: s.L.divIcon({ className: "cmap-donor", iconSize: [10, 10] }),
        }).bindTooltip(d.label, { direction: "top", offset: [0, -5] });
        marker.addTo(s.pins);
        s.donors.set(d.key, marker);
      } else {
        const at = marker.getLatLng();
        if (at.lat !== target[0] || at.lng !== target[1]) {
          const m = marker;
          m.getElement()?.classList.add("is-moving");
          m.setLatLng(target);
          setTimeout(() => m.getElement()?.classList.remove("is-moving"), MOVE_MS);
        }
        marker.setTooltipContent(d.label);
      }

      const node = marker.getElement();
      node?.classList.toggle("cmap-donor--arrived", d.status === "ARRIVED");
      node?.classList.toggle("cmap-donor--on-the-way", d.status === "ON_THE_WAY");
      node?.classList.toggle("is-dim", dim);

      if (d.requestId === selectedId && d.status === "ON_THE_WAY") {
        s.L.polyline(
          [
            [d.location.lat, d.location.lng],
            [centre.lat, centre.lng],
          ],
          { color: "#8b98a9", weight: 1, opacity: 0.6, dashArray: "2 4", interactive: false },
        ).addTo(s.lines);
      }
    }

    for (const [key, marker] of s.donors) {
      if (!seen.has(key)) {
        marker.remove();
        s.donors.delete(key);
      }
    }
    // donorsKey captures every input above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, donorsKey]);

  // Focus: the selected request's search area (plus its donors), or everything that's live.
  const focusRadiusKm = selectedId
    ? (requests.find((r) => r.id === selectedId)?.radiusKm ?? null)
    : Math.max(10, ...requests.map((r) => r.radiusKm));
  const focusKey = JSON.stringify({ selectedId, focusRadiusKm, centre });
  useEffect(() => {
    const s = state.current;
    if (!ready || !s || !centre || focusRadiusKm === null) return;
    const bounds = s.L.latLng(centre.lat, centre.lng).toBounds(focusRadiusKm * 2000);
    for (const d of donors) if (!selectedId || d.requestId === selectedId) bounds.extend([d.location.lat, d.location.lng]);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) s.map.fitBounds(bounds, { padding: [24, 24] });
    else s.map.flyToBounds(bounds, { padding: [24, 24], duration: 0.6 });
    // Re-focus only when the selection or its radius changes, not on every donor update.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, focusKey]);

  return (
    <div className="absolute inset-0">
      <div ref={el} role="region" aria-label="Map: hospital, search radius, donor density and donors on the way" className="leaflet-console isolate h-full w-full" />
      {!hasCentre && (
        <p className="absolute inset-0 grid place-items-center text-[13px] text-console-muted">Hospital location is not set.</p>
      )}
      <MapLegend minPerCell={density?.minPerCell ?? 3} />
    </div>
  );
}

function MapLegend({ minPerCell }: { minPerCell: number }) {
  return (
    <ul className="pointer-events-none absolute bottom-2 left-2 z-10 flex flex-col gap-1 rounded border border-console-border bg-console-bg px-2.5 py-2 text-[11px] text-console-muted">
      <li className="flex items-center gap-2">
        <span className="size-2.5 rounded-xs bg-console-text" aria-hidden /> Hospital
      </li>
      <li className="flex items-center gap-2">
        <span className="size-2.5 rounded-full bg-high" aria-hidden /> Donor on the way (approx.)
      </li>
      <li className="flex items-center gap-2">
        <span className="size-2.5 rounded-full bg-fulfilled" aria-hidden /> Donor arrived
      </li>
      <li className="flex items-center gap-2">
        <span className="size-2.5 bg-console-text/25" aria-hidden /> Eligible donors per cell (min {minPerCell})
      </li>
      <li className="flex items-center gap-2">
        <span className="size-2.5 rounded-full border border-dashed border-console-muted" aria-hidden /> Search radius, by urgency
      </li>
    </ul>
  );
}
