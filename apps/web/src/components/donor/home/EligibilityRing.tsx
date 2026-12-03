import { Card } from "@/components/ui";
import { REASON_COPY, formatDay } from "@/lib/format";
import type { DonorProfile } from "@/lib/types";

const DAY_MS = 24 * 60 * 60 * 1000;
const SIZE = 116;
const STROKE = 10;
const R = (SIZE - STROKE) / 2;
const C = 2 * Math.PI * R;

/** UTC midnight of an ISO timestamp or "YYYY-MM-DD" day (the API's eligibility days are UTC days). */
const utcDay = (iso: string) => {
  const d = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
};

type View =
  | { kind: "ready"; paused: boolean }
  | { kind: "countdown"; daysLeft: number; progress: number; on: string; note: string }
  | { kind: "blocked"; reasons: string[] };

function viewOf(profile: DonorProfile, now: number): View {
  const { eligible, eligibleAgainOn, reasons } = profile.eligibility;
  const health = reasons.filter((r) => r !== "UNAVAILABLE");
  if (eligible || health.length === 0) return { kind: "ready", paused: !profile.isAvailable };
  if (eligibleAgainOn) {
    const end = utcDay(eligibleAgainOn);
    const today = utcDay(new Date(now).toISOString());
    const daysLeft = Math.max(1, Math.round((end - today) / DAY_MS));
    // Progress since the last donation; without one (e.g. waiting to turn 18) the ring starts empty.
    const start = profile.lastDonationAt ? utcDay(profile.lastDonationAt) : null;
    const progress = start !== null && end > start ? Math.min(1, Math.max(0, (today - start) / (end - start))) : 0;
    return { kind: "countdown", daysLeft, progress, on: formatDay(eligibleAgainOn, { year: true }), note: REASON_COPY[health[0]!] };
  }
  return { kind: "blocked", reasons: health.map((r) => REASON_COPY[r]) };
}

/** Apple Health-style ring: a closed green ring when eligible, a countdown that fills while waiting. */
export function EligibilityRing({ profile, now }: { profile: DonorProfile; now: number }) {
  const view = viewOf(profile, now);
  const progress = view.kind === "ready" ? 1 : view.kind === "countdown" ? view.progress : 0;
  const stroke = view.kind === "ready" ? "stroke-fulfilled-ink" : "stroke-ink";

  return (
    <Card className="flex items-center gap-5">
      <div className="relative shrink-0" style={{ width: SIZE, height: SIZE }}>
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="-rotate-90" aria-hidden>
          <circle cx={SIZE / 2} cy={SIZE / 2} r={R} fill="none" strokeWidth={STROKE} className="stroke-line" />
          {progress > 0 && (
            <circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={R}
              fill="none"
              strokeWidth={STROKE}
              strokeLinecap="round"
              strokeDasharray={C}
              strokeDashoffset={C * (1 - progress)}
              className={`${stroke} motion-safe:animate-ring-draw`}
              style={{ "--ring-empty": `${C}px` } as React.CSSProperties}
            />
          )}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          {view.kind === "countdown" ? (
            <>
              <span className="text-3xl leading-none font-semibold tabular-nums">{view.daysLeft}</span>
              <span className="mt-1 text-xs text-ink-muted">{view.daysLeft === 1 ? "day" : "days"} to go</span>
            </>
          ) : view.kind === "ready" ? (
            <span className="text-sm font-semibold text-fulfilled-ink">Ready</span>
          ) : (
            <span className="text-sm font-semibold text-ink-muted">On hold</span>
          )}
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-1">
        {view.kind === "ready" && (
          <>
            <h2 className="text-xl font-semibold tracking-tight text-fulfilled-ink">Eligible now</h2>
            <p className="text-sm text-ink-muted">
              {view.paused
                ? "You can donate today, but alerts are paused, so hospitals can't reach you."
                : "You can donate today. We'll alert you when someone nearby needs you."}
            </p>
          </>
        )}
        {view.kind === "countdown" && (
          <>
            <h2 className="text-xl font-semibold tracking-tight">Eligible again on {view.on}</h2>
            <p className="text-sm text-ink-muted">{view.note}</p>
          </>
        )}
        {view.kind === "blocked" && (
          <>
            <h2 className="text-xl font-semibold tracking-tight">Not eligible right now</h2>
            {view.reasons.map((r) => (
              <p key={r} className="text-sm text-ink-muted">
                {r}
              </p>
            ))}
          </>
        )}
      </div>
    </Card>
  );
}
