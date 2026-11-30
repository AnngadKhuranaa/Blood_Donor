import { RADIUS_LADDER_KM } from "@/lib/format";

/**
 * The radius ladder (5 -> 10 -> 20 -> 35 km) as concentric rings: rings already searched are
 * filled, the current one pulses while the request is live. Text says the same thing.
 */
export function RadiusRing({ radiusKm, live }: { radiusKm: number; live: boolean }) {
  const step = RADIUS_LADDER_KM.findIndex((r) => r >= radiusKm);
  const current = step === -1 ? RADIUS_LADDER_KM.length - 1 : step;
  const atMax = current === RADIUS_LADDER_KM.length - 1;

  return (
    <div className="flex items-center gap-2.5">
      <svg viewBox="0 0 44 44" className="size-10 shrink-0" aria-hidden>
        {RADIUS_LADDER_KM.map((_, i) => {
          const r = 5 + i * 5.5;
          const done = i <= current;
          return (
            <circle
              key={i}
              cx={22}
              cy={22}
              r={r}
              fill={i === 0 && done ? "rgb(229 72 77 / 0.35)" : "none"}
              stroke={done ? "#e5484d" : "#232d3a"}
              strokeOpacity={i === current ? 1 : done ? 0.45 : 1}
              strokeWidth={i === current ? 2 : 1}
              strokeDasharray={done ? undefined : "2 3"}
              className={i === current && live ? "origin-center motion-safe:animate-pulse" : undefined}
            />
          );
        })}
        <circle cx={22} cy={22} r={2} fill="#e5484d" />
      </svg>
      <div className="text-xs leading-tight">
        <div className="font-mono font-semibold text-console-text tabular-nums">{radiusKm} km</div>
        <div className="text-console-muted">
          {live ? (atMax ? "max radius" : `step ${current + 1} of ${RADIUS_LADDER_KM.length}`) : "search radius"}
        </div>
      </div>
    </div>
  );
}
