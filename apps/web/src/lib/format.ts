import type { IneligibilityReason, Urgency } from "./types";

/** "YYYY-MM-DD" days from the API are UTC calendar days; format them in UTC so they don't shift. */
export function formatDay(isoDay: string, opts: { year?: boolean } = {}): string {
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
    ...(opts.year && { year: "numeric" }),
    timeZone: "UTC",
  }).format(new Date(`${isoDay.slice(0, 10)}T00:00:00Z`));
}

/** A timestamp (e.g. donatedAt), shown as a date in the viewer's own time zone. */
export function formatDate(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }).format(new Date(iso));
}

export function formatDateTime(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(
    new Date(iso),
  );
}

/** "in 3 h", "in 40 min", "overdue". */
export function timeUntil(iso: string, now = Date.now()): string {
  const mins = Math.round((new Date(iso).getTime() - now) / 60_000);
  if (mins <= 0) return "now";
  if (mins < 60) return `within ${mins} min`;
  const hours = Math.round(mins / 60);
  if (hours < 48) return `within ${hours} h`;
  return `within ${Math.round(hours / 24)} days`;
}

export function formatDistance(km: number | null): string {
  if (km === null) return "Distance unknown";
  return km < 1 ? `${Math.round(km * 1000)} m away` : `${km.toFixed(1)} km away`;
}

export const URGENCY_LABEL: Record<Urgency, string> = {
  CRITICAL: "Critical",
  HIGH: "High",
  NORMAL: "Normal",
};

/** Friendly copy for why a donor can't give right now. */
export const REASON_COPY: Record<IneligibilityReason, string> = {
  UNDER_MIN_AGE: "Donors need to be at least 18.",
  OVER_MAX_AGE: "Donation is open up to age 65.",
  UNDER_MIN_WEIGHT: "Donors need to weigh at least 45 kg.",
  DONATION_INTERVAL: "Your body is still rebuilding after your last donation.",
  UNAVAILABLE: "You've paused alerts.",
};

export const unitsLabel = (n: number) => `${n} unit${n === 1 ? "" : "s"}`;
