"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PulseDot } from "@/components/PulseDot";
import { Toggle } from "@/components/Toggle";
import { UrgencyBadge } from "@/components/UrgencyBadge";
import { Card, ErrorNote, FullScreenLoader, btn, errorMessage } from "@/components/ui";
import { api, isApiError } from "@/lib/api";
import { REASON_COPY, formatDate, formatDay, formatDistance } from "@/lib/format";
import { useRealtimeEvents } from "@/lib/realtime";
import type { DonorProfile, DonorRequest } from "@/lib/types";
import { useLoad } from "@/lib/useLoad";
import { useUser } from "@/components/RoleGate";
import { DonorHeader } from "./DonorHeader";

export function HomeScreen() {
  const user = useUser();
  const router = useRouter();
  const profile = useLoad(api.donor.profile);
  const alerts = useLoad(api.donor.alerts);
  const needsOnboarding = isApiError(profile.error, "NOT_FOUND");

  useEffect(() => {
    if (needsOnboarding) router.replace("/donor/onboarding");
  }, [needsOnboarding, router]);

  // New alert, accepted elsewhere, covered, donated: refresh both cards.
  useRealtimeEvents(() => {
    alerts.reload();
    profile.reload();
  });

  if (!profile.data) {
    if (profile.error && !needsOnboarding) {
      return (
        <Shell>
          <ErrorNote>{errorMessage(profile.error)}</ErrorNote>
        </Shell>
      );
    }
    return <FullScreenLoader />;
  }

  const firstName = user.name.split(" ")[0];
  return (
    <Shell>
      <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Hi {firstName}</h1>

      {alerts.data?.map((a) => <ActiveAlert key={a.id} alert={a} />)}

      <div className="grid gap-4 md:grid-cols-2">
        <EligibilityCard profile={profile.data} />
        <AvailabilityCard profile={profile.data} onChange={profile.setData} />
      </div>

      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm text-ink-muted">Last donation</p>
          <p className="font-semibold">
            {profile.data.lastDonationAt ? formatDate(profile.data.lastDonationAt) : "Not yet with Pulse"}
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/donor/onboarding" className={btn.secondary}>
            Edit profile
          </Link>
          <Link href="/donor/history" className={btn.secondary}>
            History
          </Link>
        </div>
      </Card>
    </Shell>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-5 sm:px-6 sm:py-8">
      <DonorHeader />
      {children}
    </main>
  );
}

function ActiveAlert({ alert }: { alert: DonorRequest }) {
  const href = `/donor/requests/${alert.id}`;
  if (alert.myResponse.status === "NOTIFIED") {
    return (
      <Link
        href={href}
        className="group flex animate-rise flex-col gap-3 rounded-3xl bg-blood p-5 text-white shadow-lift transition hover:bg-blood-dark sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex flex-col gap-1">
          <span className="inline-flex items-center gap-2 text-sm font-semibold uppercase tracking-wide">
            <PulseDot className="text-white" /> Someone nearby needs you
          </span>
          <span className="text-lg font-semibold">
            {alert.bloodGroup} needed at {alert.hospital.name}
          </span>
          <span className="text-sm text-white/85">
            {alert.hospital.city} · {formatDistance(alert.distanceKm)}
          </span>
        </div>
        <span className="inline-flex items-center gap-3">
          <UrgencyBadge urgency={alert.urgency} tone="inverse" />
          <span className="rounded-full bg-white px-4 py-2 font-semibold text-blood group-hover:bg-cream">
            Respond
          </span>
        </span>
      </Link>
    );
  }
  return (
    <Link
      href={href}
      className="flex flex-col gap-1 rounded-3xl bg-white p-5 shadow-soft ring-2 ring-fulfilled/50 transition hover:ring-fulfilled"
    >
      <span className="text-sm font-semibold text-fulfilled-ink">
        {alert.myResponse.status === "ARRIVED" ? "Checked in" : "You're confirmed"}
      </span>
      <span className="text-lg font-semibold">{alert.hospital.name}</span>
      <span className="text-sm text-ink-muted">Open directions and the hospital&apos;s number →</span>
    </Link>
  );
}

function EligibilityCard({ profile }: { profile: DonorProfile }) {
  const { eligible, eligibleAgainOn, reasons } = profile.eligibility;
  const otherReasons = reasons.filter((r) => r !== "UNAVAILABLE");
  const pausedOnly = reasons.length === 1 && reasons[0] === "UNAVAILABLE";

  let title: string;
  let tone: "ok" | "wait" | "paused";
  if (eligible) {
    title = "Eligible now";
    tone = "ok";
  } else if (pausedOnly) {
    title = "Alerts paused";
    tone = "paused";
  } else if (eligibleAgainOn) {
    title = `Eligible again on ${formatDay(eligibleAgainOn)}`;
    tone = "wait";
  } else {
    title = "Not eligible right now";
    tone = "wait";
  }

  return (
    <Card className="flex items-start gap-4">
      <div
        className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-blood-soft text-2xl font-bold text-blood"
        aria-label={`Blood group ${profile.bloodGroup}`}
      >
        {profile.bloodGroup}
      </div>
      <div className="flex flex-col gap-1">
        <p
          className={`inline-flex items-center gap-2 text-lg font-semibold ${
            tone === "ok" ? "text-fulfilled-ink" : tone === "paused" ? "text-ink-muted" : "text-high-ink"
          }`}
        >
          <span aria-hidden>{tone === "ok" ? "●" : tone === "paused" ? "❚❚" : "◐"}</span>
          {title}
        </p>
        {eligible ? (
          <p className="text-sm text-ink-muted">
            We&apos;ll alert you when someone nearby needs a donor like you.
          </p>
        ) : (
          <ul className="text-sm text-ink-muted">
            {(pausedOnly ? reasons : otherReasons).map((r) => (
              <li key={r}>{REASON_COPY[r]}</li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}

function AvailabilityCard({ profile, onChange }: { profile: DonorProfile; onChange: (p: DonorProfile) => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle(next: boolean) {
    setPending(true);
    setError(null);
    try {
      onChange(await api.donor.setAvailability(next));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-lg font-semibold">{profile.isAvailable ? "Available for alerts" : "Not available"}</p>
          <p className="text-sm text-ink-muted">
            {profile.isAvailable
              ? "Travelling or unwell? Pause alerts anytime."
              : "You won't get alerts until you switch this back on."}
          </p>
        </div>
        <Toggle checked={profile.isAvailable} onChange={toggle} disabled={pending} label="Available for alerts" />
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
    </Card>
  );
}
