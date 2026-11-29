/** One heartbeat (P wave, QRS spike, T wave) across 200 units, baseline at y=30. */
const BEAT = "h40 l6 -5 l6 5 h18 l4 5 l7 -27 l7 34 l5 -12 h17 q10 -9 20 0 h60";
const PATH = `M0 30 ${BEAT} ${BEAT}`;

/**
 * Heart-monitor trace: a faint full trace with a bright segment sweeping along it.
 * pathLength="100" makes the dash maths independent of the drawn length.
 * Decorative only; static (no sweep) for users who prefer reduced motion.
 */
export function EcgLine({ className = "h-16 w-full text-white" }: { className?: string }) {
  return (
    <svg viewBox="0 0 400 60" preserveAspectRatio="none" className={className} fill="none" aria-hidden>
      <path d={PATH} stroke="currentColor" strokeOpacity={0.25} strokeWidth={2} vectorEffect="non-scaling-stroke" />
      <path
        d={PATH}
        pathLength={100}
        stroke="currentColor"
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeDasharray="24 76"
        vectorEffect="non-scaling-stroke"
        className="motion-safe:animate-ecg-sweep motion-reduce:[stroke-dasharray:none]"
        style={{ filter: "drop-shadow(0 0 6px rgb(255 255 255 / 0.7))" }}
      />
    </svg>
  );
}
