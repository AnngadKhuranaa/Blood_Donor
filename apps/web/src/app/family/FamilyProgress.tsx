import type { RequestProgress } from "@/lib/types";

/** "2 of 3 donors confirmed": counts only, never who (family never sees donor details). */
export function confirmedText(p: RequestProgress): string {
  const extra = p.confirmed - p.unitsNeeded;
  if (extra > 0) return `${p.unitsNeeded} of ${p.unitsNeeded} donors confirmed, +${extra} standby`;
  return `${p.confirmed} of ${p.unitsNeeded} donor${p.unitsNeeded === 1 ? "" : "s"} confirmed`;
}

export function ProgressBar({ p }: { p: RequestProgress }) {
  const confirmed = Math.min(100, (p.confirmed / p.unitsNeeded) * 100);
  const donated = Math.min(100, (p.donated / p.unitsNeeded) * 100);
  return (
    <div
      className="relative h-2 overflow-hidden rounded-full bg-cream-deep"
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={p.unitsNeeded}
      aria-valuenow={Math.min(p.confirmed, p.unitsNeeded)}
      aria-label="Donors confirmed"
    >
      <div className="absolute inset-y-0 left-0 rounded-full bg-blood/40 transition-[width] duration-700" style={{ width: `${confirmed}%` }} />
      <div className="absolute inset-y-0 left-0 rounded-full bg-fulfilled transition-[width] duration-700" style={{ width: `${donated}%` }} />
    </div>
  );
}
