import type { ActivityEvent, BloodGroup, IneligibilityReason, RequestProgress, RequestStatus, RequestSummary, ResponseStatus, Role, Urgency } from "./types";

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

/** Where each role lands after login. */
export const HOME_FOR_ROLE: Record<Role, string> = {
  DONOR: "/donor",
  HOSPITAL_STAFF: "/console",
  FAMILY: "/family",
  ADMIN: "/admin",
};

/** Mirror of MATCHING.RADIUS_LADDER_KM in apps/api/src/config/rules.ts (display only). */
export const RADIUS_LADDER_KM = [5, 10, 20, 35] as const;

/** Mirror of COMPATIBLE_DONORS in apps/api/src/config/rules.ts (display only): recipient -> donor groups. */
export const COMPATIBLE_DONORS: Readonly<Record<BloodGroup, readonly BloodGroup[]>> = {
  "O-": ["O-"],
  "O+": ["O-", "O+"],
  "A-": ["A-", "O-"],
  "A+": ["A+", "A-", "O+", "O-"],
  "B-": ["B-", "O-"],
  "B+": ["B+", "B-", "O+", "O-"],
  "AB-": ["AB-", "A-", "B-", "O-"],
  "AB+": ["O-", "O+", "A-", "A+", "B-", "B+", "AB-", "AB+"],
};

/** Compact elapsed time for dense rows: "45s", "12m", "3h 05m", "2d 4h". */
export function formatElapsed(fromIso: string, now = Date.now()): string {
  const s = Math.max(0, Math.floor((now - new Date(fromIso).getTime()) / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** A duration in seconds: "48s", "4m 12s", "1h 20m". */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  if (m < 60) return `${m}m ${String(seconds % 60).padStart(2, "0")}s`;
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
}

/** 24-hour wall clock with seconds, for the activity ticker: "14:32:05". */
export function formatClock(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).format(
    new Date(iso),
  );
}

export const REQUEST_STATUS_LABEL: Record<RequestStatus, string> = {
  PENDING_VERIFICATION: "Awaiting confirmation",
  OPEN: "Live",
  FULFILLED: "Fulfilled",
  CANCELLED: "Cancelled",
  EXPIRED: "Expired",
  REJECTED: "Rejected",
};

export const RESPONSE_STATUS_LABEL: Record<ResponseStatus, string> = {
  NOTIFIED: "Alerted",
  ACCEPTED: "On the way",
  DECLINED: "Declined",
  ARRIVED: "Arrived",
  DONATED: "Donated",
  NO_SHOW: "No-show",
  CANCELLED_BY_SYSTEM: "Released",
};

export function formatTime(iso: string): string {
  return new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit" }).format(new Date(iso));
}

/** "just now", "12 min ago", "3 h ago", else a date. */
export function timeAgo(iso: string, now = Date.now()): string {
  const mins = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return formatDateTime(iso);
}

export function activityText(e: ActivityEvent): string {
  const donors = (n = 0) => `${n} donor${n === 1 ? "" : "s"}`;
  switch (e.type) {
    case "CREATED":
      return e.source === "FAMILY" ? "Raised by the patient's family" : "Request raised by hospital";
    case "ALERTED":
      return `${donors(e.count)} alerted`;
    case "ACCEPTED":
      return `${e.donorName} accepted`;
    case "DECLINED":
      return "A donor declined";
    case "ARRIVED":
      return `${e.donorName} arrived`;
    case "NO_SHOW":
      return `${e.donorName} marked no-show`;
    case "DONATED":
      return `${e.donorName} donated`;
    case "RELEASED":
      return `${donors(e.count)} still waiting released`;
    case "CLOSED":
      return `Request ${REQUEST_STATUS_LABEL[e.status ?? "CANCELLED"].toLowerCase()}`;
  }
}

/** Default "needed by" for forms: now + hours, as a datetime-local value in the viewer's zone. */
export function localDateTimeInput(hoursFromNow: number): string {
  const d = new Date(Date.now() + hoursFromNow * 3600_000);
  d.setSeconds(0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

/** Apply a socket `request:update` summary to a request already on screen. */
export function applySummary<T extends RequestSummaryFields>(r: T, s: RequestSummaryFields & { id: string }): T {
  return {
    ...r,
    status: s.status,
    urgency: s.urgency,
    unitsNeeded: s.unitsNeeded,
    currentRadiusKm: s.currentRadiusKm,
    needsEscalation: s.needsEscalation,
    updatedAt: s.updatedAt,
    progress: s.progress,
  };
}

type RequestSummaryFields = Omit<RequestSummary, "id" | "hospitalId">;

/** Everyone ever alerted for a request, whatever they did next (notified counts only those still deciding). */
export function totalAlerted(p: RequestProgress): number {
  return p.notified + p.accepted + p.declined + p.arrived + p.donated + p.noShow + p.cancelled;
}
