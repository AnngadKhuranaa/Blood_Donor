"use client";

import type * as Leaflet from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { LatLng } from "@/lib/types";

export interface MapMarker {
  position: LatLng;
  kind: "hospital" | "me" | "donor";
  label: string;
  /** Pin the user can drag to correct their location. */
  draggable?: boolean;
}

/**
 * Thin Leaflet + OpenStreetMap wrapper. Leaflet touches `window` on import, so it is loaded in an
 * effect (browser only). Markers are divIcons styled in globals.css, so no marker images needed.
 * With `onPick`, clicking the map or dragging a draggable marker reports the new position.
 */
export function LeafletMap({
  center,
  zoom = 13,
  markers = [],
  circle,
  theme = "light",
  onPick,
  className = "h-56 w-full",
  label = "Map",
}: {
  /** Initial view only; later changes follow the markers. */
  center: LatLng;
  zoom?: number;
  markers?: MapMarker[];
  /** e.g. the current search radius around the hospital. */
  circle?: { center: LatLng; radiusKm: number };
  /** "dark" inverts the OSM tiles for the console (CSS filter, same tile source). */
  theme?: "light" | "dark";
  onPick?: (p: LatLng) => void;
  className?: string;
  label?: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<{ L: typeof Leaflet; map: Leaflet.Map; layer: Leaflet.LayerGroup } | null>(null);
  const [ready, setReady] = useState(false);
  const [initial] = useState({ center, zoom });
  const pick = useEffectEvent((p: LatLng) => onPick?.(p));
  const pickable = onPick !== undefined;

  useEffect(() => {
    let cancelled = false;
    void import("leaflet").then(({ default: L }) => {
      if (cancelled || !el.current) return;
      const m = L.map(el.current, {
        center: [initial.center.lat, initial.center.lng],
        zoom: initial.zoom,
        scrollWheelZoom: false, // don't hijack page scrolling on phones/trackpads
      });
      L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(m);
      if (pickable) m.on("click", (e) => pick({ lat: e.latlng.lat, lng: e.latlng.lng }));
      map.current = { L, map: m, layer: L.layerGroup().addTo(m) };
      setReady(true);
    });
    // Leaflet measures its container once; re-measure when CSS layout resizes it (grids, rotation).
    const resize = new ResizeObserver(() => map.current?.map.invalidateSize());
    if (el.current) resize.observe(el.current);
    return () => {
      cancelled = true;
      resize.disconnect();
      map.current?.map.remove();
      map.current = null;
    };
  }, [initial, pickable]);

  // Compare by value: callers build a new markers array on every render.
  const markersKey = JSON.stringify({ markers, circle });
  useEffect(() => {
    const current = map.current;
    if (!ready || !current) return;
    const { L, map: m, layer } = current;
    const { markers: list, circle: ring } = JSON.parse(markersKey) as {
      markers: MapMarker[];
      circle?: { center: LatLng; radiusKm: number };
    };

    m.invalidateSize(); // fit against the real size, not the size at creation
    layer.clearLayers();
    for (const mk of list) {
      const marker = L.marker([mk.position.lat, mk.position.lng], {
        draggable: mk.draggable ?? false,
        title: mk.label,
        alt: mk.label,
        icon: L.divIcon({ className: `pulse-marker pulse-marker--${mk.kind}`, iconSize: [18, 18] }),
      }).bindTooltip(mk.label);
      if (mk.draggable) {
        marker.on("dragend", () => {
          const p = marker.getLatLng();
          pick({ lat: p.lat, lng: p.lng });
        });
      }
      layer.addLayer(marker);
    }

    let bounds = list.length > 0 ? L.latLngBounds(list.map((mk) => [mk.position.lat, mk.position.lng])) : null;
    if (ring) {
      const c = L.circle([ring.center.lat, ring.center.lng], {
        radius: ring.radiusKm * 1000,
        color: "#e5484d",
        weight: 1.5,
        dashArray: "4 6",
        fillOpacity: 0.06,
        interactive: false,
      });
      layer.addLayer(c);
      // Fit the search area unless donors are already spread wider than it.
      bounds = bounds ? bounds.extend(c.getBounds()) : c.getBounds();
    }

    if (bounds && (list.length > 1 || ring)) {
      m.fitBounds(bounds, { padding: [36, 36] });
    } else if (list.length === 1) {
      m.setView([list[0]!.position.lat, list[0]!.position.lng], Math.max(m.getZoom(), 14));
    }
  }, [ready, markersKey]);

  return (
    <div
      ref={el}
      role="region"
      aria-label={label}
      className={`isolate overflow-hidden rounded-2xl ${theme === "dark" ? "leaflet-dark bg-console-raised" : "bg-cream-deep"} ${className}`}
    />
  );
}
