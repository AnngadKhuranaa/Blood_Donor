"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useUser } from "@/components/RoleGate";
import { ActiveAlert } from "@/components/donor/home/ActiveAlert";
import { EligibilityRing } from "@/components/donor/home/EligibilityRing";
import { Greeting } from "@/components/donor/home/Greeting";
import { CardSkeleton, GreetingSkeleton, RingSkeleton } from "@/components/donor/home/HomeSkeleton";
import { Impact } from "@/components/donor/home/Impact";
import { NearbyNeed } from "@/components/donor/home/NearbyNeed";
import { ProfilePrompt } from "@/components/donor/home/ProfilePrompt";
import { RecentActivity } from "@/components/donor/home/RecentActivity";
import { ErrorNote, errorMessage } from "@/components/ui";
import { api, isApiError } from "@/lib/api";
import { RADIUS_LADDER_KM } from "@/lib/format";
import { useRealtimeEvents } from "@/lib/realtime";
import { useLoad } from "@/lib/useLoad";
import { useNow } from "@/lib/useNow";
import { DonorHeader } from "./DonorHeader";

/**
 * Donor home, mobile-first (390px), a centred 480px column on larger screens. Top to bottom:
 * greeting + availability, live alert (if any), eligibility ring, nearby need, impact, recent
 * activity, and a profile prompt when something that stops Pulse reaching the donor is missing.
 * Each section loads on its own and shows a placeholder in its own shape meanwhile.
 */
export function HomeScreen() {
  const user = useUser();
  const router = useRouter();
  const profile = useLoad(api.donor.profile);
  const alerts = useLoad(api.donor.alerts);
  const nearby = useLoad(api.donor.nearby);
  const stats = useLoad(api.donor.stats);
  const now = useNow(60_000);
  const needsOnboarding = isApiError(profile.error, "NOT_FOUND");

  useEffect(() => {
    if (needsOnboarding) router.replace("/donor/onboarding");
  }, [needsOnboarding, router]);

  const reloadAll = () => {
    profile.reload();
    alerts.reload();
    nearby.reload();
    stats.reload();
  };

  // New alert, accepted elsewhere, covered, donated: everything on this screen can change.
  useRealtimeEvents(reloadAll);

  // Other hospitals' requests aren't pushed to this donor; refresh "nearby" when the app comes back.
  const reloadNearby = nearby.reload;
  const reloadAlerts = alerts.reload;
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        reloadNearby();
        reloadAlerts();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reloadNearby, reloadAlerts]);

  if (profile.error && !needsOnboarding) {
    return (
      <Shell>
        <ErrorNote>{errorMessage(profile.error)}</ErrorNote>
      </Shell>
    );
  }

  const p = profile.data;
  const firstName = user.name.split(" ")[0] ?? user.name;
  const pendingAlert = alerts.data?.some((a) => a.myResponse.status === "NOTIFIED") ?? false;
  const radiusKm = nearby.data?.radiusKm ?? RADIUS_LADDER_KM[RADIUS_LADDER_KM.length - 1];

  return (
    <Shell>
      {p ? (
        <Greeting firstName={firstName} profile={p} radiusKm={radiusKm} now={now} onProfile={profile.setData} />
      ) : (
        <GreetingSkeleton />
      )}

      {alerts.data?.map((a) => <ActiveAlert key={a.id} alert={a} />)}

      {p ? <EligibilityRing profile={p} now={now} /> : <RingSkeleton />}

      <Section title="Nearby need">
        {nearby.error ? (
          <ErrorNote>{errorMessage(nearby.error)}</ErrorNote>
        ) : nearby.data && p ? (
          <NearbyNeed nearby={nearby.data} profile={p} now={now} />
        ) : (
          <CardSkeleton lines={4} tall />
        )}
      </Section>

      <Section title="Your impact">
        {stats.error ? <ErrorNote>{errorMessage(stats.error)}</ErrorNote> : stats.data ? <Impact stats={stats.data} /> : <CardSkeleton lines={4} />}
      </Section>

      <Section
        title="Recent activity"
        action={
          <Link href="/donor/history" className="text-sm font-medium text-ink-muted underline-offset-4 hover:text-ink hover:underline">
            All donations
          </Link>
        }
      >
        {stats.data ? <RecentActivity activity={stats.data.activity} /> : stats.error ? null : <CardSkeleton lines={3} />}
      </Section>

      {p && <ProfilePrompt profile={p} phone={user.phone} primary={!pendingAlert} onChanged={profile.reload} />}
    </Shell>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-120 flex-1 flex-col gap-7 px-5 pt-4 pb-12">
      <DonorHeader />
      {children}
    </main>
  );
}

function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-xl font-semibold tracking-tight">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
