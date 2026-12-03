import Link from "next/link";
import { PulseDot } from "@/components/PulseDot";
import { UrgencyBadge } from "@/components/UrgencyBadge";
import { formatDistance } from "@/lib/format";
import type { DonorRequest } from "@/lib/types";

/**
 * A live alert (the screen's one red, primary action) or an active commitment. Tapping opens the
 * full-screen alert / accepted view, which stays exactly as it is.
 */
export function ActiveAlert({ alert }: { alert: DonorRequest }) {
  const href = `/donor/requests/${alert.id}`;
  if (alert.myResponse.status === "NOTIFIED") {
    return (
      <Link
        href={href}
        className="flex animate-rise flex-col gap-4 rounded-3xl bg-blood p-5 text-white shadow-lift transition hover:bg-blood-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blood"
      >
        <span className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider uppercase">
          <PulseDot className="text-white" /> Someone nearby needs you
        </span>
        <span className="flex items-end justify-between gap-4">
          <span className="flex flex-col gap-1">
            <span className="text-2xl font-semibold tracking-tight">{alert.bloodGroup} needed</span>
            <span className="text-sm text-white/85">
              {alert.hospital.name} · {formatDistance(alert.distanceKm)}
            </span>
          </span>
          <UrgencyBadge urgency={alert.urgency} tone="inverse" />
        </span>
        <span className="flex min-h-12 items-center justify-center rounded-full bg-white font-semibold text-blood">Respond</span>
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
      <span className="text-sm text-ink-muted">Directions and the hospital&apos;s number</span>
    </Link>
  );
}
