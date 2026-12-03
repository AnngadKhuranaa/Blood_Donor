import Link from "next/link";
import { UrgencyBadge } from "@/components/UrgencyBadge";
import { Card, btn } from "@/components/ui";
import { formatDay, timeUntil } from "@/lib/format";
import type { DonorNearby, DonorProfile, Urgency } from "@/lib/types";

const EDGE: Record<Urgency, string> = {
  CRITICAL: "border-l-blood",
  HIGH: "border-l-high",
  NORMAL: "border-l-ink/20",
};

/**
 * Open requests nearby this donor could help with, and the most urgent one. That card opens the
 * alert screen only when the donor was alerted for it: accepting requires an alert, and Pulse
 * alerts nearest eligible donors first.
 */
export function NearbyNeed({ nearby, profile, now }: { nearby: DonorNearby; profile: DonorProfile; now: number }) {
  if (!nearby.hasLocation) {
    return (
      <Card className="flex flex-col items-start gap-3">
        <p className="text-lg font-semibold">Add your location to see who nearby needs you</p>
        <p className="text-sm text-ink-muted">Pulse only alerts donors close to the hospital. Without a location, it can&apos;t reach you.</p>
        <Link href="/donor/onboarding" className={btn.secondary}>
          Add location
        </Link>
      </Card>
    );
  }

  if (nearby.count === 0 || !nearby.top) {
    return (
      <Card className="flex flex-col gap-1">
        <p className="text-lg font-semibold">All quiet near you</p>
        <p className="text-sm text-ink-muted">
          No open request within {nearby.radiusKm} km needs your group right now. We&apos;ll alert you the moment one does.
        </p>
      </Card>
    );
  }

  const t = nearby.top;
  const { eligible, eligibleAgainOn } = profile.eligibility;
  const footnote = t.alerted
    ? null
    : !eligible && eligibleAgainOn
      ? `You can give again from ${formatDay(eligibleAgainOn)}.`
      : "You haven't been alerted for this one. Pulse alerts the nearest donors first and widens the search if it needs more.";

  const body = (
    <>
      <div className="flex items-center justify-between gap-3">
        <UrgencyBadge urgency={t.urgency} />
        <span className="text-sm text-ink-muted tabular-nums">{t.distanceKm} km away</span>
      </div>
      <div>
        <p className="text-2xl font-semibold tracking-tight">{t.bloodGroup} needed</p>
        <p className="text-sm text-ink-muted">
          {t.hospital.name}, {t.hospital.city} · needed {timeUntil(t.neededBy, now)}
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <div className="h-1.5 overflow-hidden rounded-full bg-line" aria-hidden>
          <div className="h-full rounded-full bg-ink" style={{ width: `${Math.min(100, (t.confirmed / t.unitsNeeded) * 100)}%` }} />
        </div>
        <p className="text-sm text-ink-muted">
          <span className="font-semibold text-ink tabular-nums">{t.confirmed}</span> of {t.unitsNeeded} donor
          {t.unitsNeeded === 1 ? "" : "s"} confirmed
        </p>
      </div>
      {t.alerted ? (
        <span className="text-sm font-semibold text-ink">You&apos;ve been alerted · Open</span>
      ) : (
        footnote && <p className="text-sm text-ink-muted">{footnote}</p>
      )}
    </>
  );

  const cardClass = `flex flex-col gap-4 rounded-3xl border-l-4 bg-white p-5 shadow-soft ${EDGE[t.urgency]}`;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-ink-muted">
        <span className="mr-1.5 text-3xl font-semibold text-ink tabular-nums">{nearby.count}</span>
        open request{nearby.count === 1 ? "" : "s"} within {nearby.radiusKm} km you could help with
      </p>
      {t.alerted ? (
        <Link href={`/donor/requests/${t.id}`} className={`${cardClass} transition hover:shadow-lift`}>
          {body}
        </Link>
      ) : (
        <div className={cardClass}>{body}</div>
      )}
    </div>
  );
}
