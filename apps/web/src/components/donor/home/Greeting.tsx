"use client";

import { useState } from "react";
import { Toggle } from "@/components/Toggle";
import { ErrorNote, errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import type { DonorProfile } from "@/lib/types";

function partOfDay(now: number): string {
  const h = new Date(now).getHours();
  return h < 5 ? "Good evening" : h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

/** Name, blood group, and the one setting a donor changes often: availability. */
export function Greeting({
  firstName,
  profile,
  radiusKm,
  now,
  onProfile,
}: {
  firstName: string;
  profile: DonorProfile;
  radiusKm: number;
  now: number;
  onProfile: (p: DonorProfile) => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const on = profile.isAvailable;

  async function toggle(next: boolean) {
    setPending(true);
    setError(null);
    try {
      onProfile(await api.donor.setAvailability(next));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="flex flex-col gap-5">
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-ink-muted">{partOfDay(now)},</p>
          <h1 className="text-[34px] leading-tight font-semibold tracking-tight">{firstName}</h1>
        </div>
        <div
          className="flex size-16 shrink-0 flex-col items-center justify-center rounded-2xl bg-blood-soft text-blood-dark"
          aria-label={`Blood group ${profile.bloodGroup}`}
        >
          <span className="text-2xl leading-none font-bold">{profile.bloodGroup}</span>
          <span className="mt-1 text-[10px] font-semibold tracking-wider uppercase" aria-hidden>
            Group
          </span>
        </div>
      </div>

      <div
        className={`flex items-center justify-between gap-4 rounded-3xl p-5 transition-colors ${
          on ? "bg-white shadow-soft" : "bg-cream-deep ring-1 ring-line"
        }`}
      >
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-lg font-semibold">
            <span className={`size-2.5 shrink-0 rounded-full ${on ? "bg-fulfilled" : "bg-ink/30"}`} aria-hidden />
            {on ? "Available" : "Alerts paused"}
          </p>
          <p className="text-sm text-ink-muted">
            {on ? `Hospitals within ${radiusKm} km can alert you.` : "No alerts until you switch this back on."}
          </p>
        </div>
        <Toggle size="lg" checked={on} onChange={toggle} disabled={pending} label="Available for alerts" />
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
    </section>
  );
}
