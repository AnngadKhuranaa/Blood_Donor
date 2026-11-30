"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { RequestFields, readRequestFields } from "@/components/RequestFields";
import { Card, ErrorNote, btn, errorMessage, input } from "@/components/ui";
import { api } from "@/lib/api";
import type { LatLng } from "@/lib/types";
import { useLoad } from "@/lib/useLoad";
import { FamilyShell } from "../FamilyShell";

/**
 * A family picks the VERIFIED hospital treating the patient. The request stays "waiting for
 * hospital" until staff there confirm it; only then are donors alerted.
 */
export function NewFamilyRequestScreen() {
  const router = useRouter();
  const [near, setNear] = useState<LatLng | null>(null);
  const [locating, setLocating] = useState(false);
  const [query, setQuery] = useState("");
  const [hospitalId, setHospitalId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const hospitals = useLoad(() => api.hospitals.verified(near ?? undefined), near ? `${near.lat},${near.lng}` : "");

  function sortByNearest() {
    if (!("geolocation" in navigator)) return setError("This browser can't share location. Search by name instead.");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setNear({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setLocating(false);
      },
      () => {
        setError("We couldn't get your location. Search by name or city instead.");
        setLocating(false);
      },
      { timeout: 10_000, maximumAge: 300_000 },
    );
  }

  const q = query.trim().toLowerCase();
  const shown = (hospitals.data ?? []).filter(
    (h) => !q || h.name.toLowerCase().includes(q) || h.city.toLowerCase().includes(q),
  );

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!hospitalId) return setError("Please choose the hospital treating the patient.");
    setPending(true);
    setError(null);
    try {
      const created = await api.requests.create({ ...readRequestFields(new FormData(e.currentTarget)), hospitalId });
      router.replace(`/family/requests/${created.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setPending(false);
    }
  }

  return (
    <FamilyShell>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Raise a blood request</h1>
        <p className="mt-1 text-ink-muted">
          The hospital will check the details with you, usually by phone, before any donor is alerted. This keeps
          requests real and donors&apos; trust intact.
        </p>
      </div>

      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <Card className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">Which hospital is treating the patient?</h2>
            <button type="button" onClick={sortByNearest} disabled={locating} className={btn.ghost}>
              {locating ? "Finding you…" : near ? "Sorted by distance ✓" : "Sort by nearest"}
            </button>
          </div>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by hospital name or city"
            aria-label="Search hospitals"
            className={input}
          />
          {hospitals.error ? (
            <ErrorNote>{errorMessage(hospitals.error)}</ErrorNote>
          ) : !hospitals.data ? (
            <div className="h-32 animate-pulse rounded-2xl bg-cream-deep" aria-hidden />
          ) : shown.length === 0 ? (
            <p className="text-sm text-ink-muted">No verified hospital matches. Only verified hospitals can receive requests.</p>
          ) : (
            <fieldset className="flex max-h-80 flex-col gap-2 overflow-y-auto">
              <legend className="sr-only">Hospital</legend>
              {shown.map((h) => (
                <label
                  key={h.id}
                  className="flex cursor-pointer items-start gap-3 rounded-2xl p-3 ring-1 ring-line transition hover:bg-cream has-checked:bg-blood-soft has-checked:ring-2 has-checked:ring-blood has-focus-visible:outline-2 has-focus-visible:outline-blood"
                >
                  <input
                    type="radio"
                    name="hospital"
                    value={h.id}
                    checked={hospitalId === h.id}
                    onChange={() => setHospitalId(h.id)}
                    className="mt-1 accent-blood"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{h.name}</span>
                    <span className="block text-sm text-ink-muted">{h.address}</span>
                  </span>
                  {h.distanceKm != null && (
                    <span className="tabular shrink-0 text-sm font-medium text-ink-muted">{h.distanceKm.toFixed(1)} km</span>
                  )}
                </label>
              ))}
            </fieldset>
          )}
        </Card>

        <Card>
          <h2 className="mb-4 text-lg font-semibold">About the request</h2>
          <RequestFields tone="light" />
        </Card>

        {error && <ErrorNote>{error}</ErrorNote>}
        <button type="submit" className={btn.primary} disabled={pending}>
          {pending ? "Sending…" : "Send to hospital"}
        </button>
      </form>
    </FamilyShell>
  );
}
