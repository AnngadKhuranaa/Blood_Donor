import { URGENCY_LABEL } from "@/lib/format";
import type { Urgency } from "@/lib/types";
import { PulseDot } from "./PulseDot";

/**
 * Urgency is always colour + text (SPEC section 10: never rely on colour alone).
 *   console: dark hospital console
 *   light:   donor / family side (darker ink variants keep 4.5:1 contrast on cream)
 *   inverse: on the full-red alert screen, where the label text carries the meaning
 */
type Tone = "console" | "light" | "inverse";

const STYLES: Record<Tone, Record<Urgency, string>> = {
  console: {
    CRITICAL: "bg-critical/15 text-critical ring-critical/40",
    HIGH: "bg-high/15 text-high ring-high/40",
    NORMAL: "bg-normal/15 text-console-text ring-normal/40",
  },
  light: {
    CRITICAL: "bg-blood-soft text-blood-dark ring-blood/25",
    HIGH: "bg-high/15 text-high-ink ring-high/40",
    NORMAL: "bg-ink/5 text-ink-muted ring-ink/10",
  },
  inverse: {
    CRITICAL: "bg-white text-blood-dark ring-white",
    HIGH: "bg-white/90 text-blood-dark ring-white/90",
    NORMAL: "bg-white/20 text-white ring-white/40",
  },
};

export function UrgencyBadge({
  urgency,
  tone = "light",
  live = false,
  className = "",
}: {
  urgency: Urgency;
  tone?: Tone;
  /** Show the pulse dot (active requests). */
  live?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold uppercase tracking-wide ring-1 ring-inset ${STYLES[tone][urgency]} ${className}`}
    >
      {live ? <PulseDot className="text-current" /> : <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      <span>
        {URGENCY_LABEL[urgency]}
        <span className="sr-only"> urgency</span>
      </span>
    </span>
  );
}
