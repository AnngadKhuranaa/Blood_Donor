/**
 * Live indicator: a solid dot with an expanding ring. Colour comes from the text colour
 * (e.g. `text-critical`). The ring only animates when the user allows motion.
 */
export function PulseDot({ className = "text-critical", label }: { className?: string; label?: string }) {
  return (
    <span className={`relative inline-flex size-2.5 shrink-0 ${className}`} role={label ? "status" : undefined}>
      <span className="absolute inset-0 rounded-full bg-current motion-safe:animate-pulse-ring" aria-hidden />
      <span className="relative inline-flex size-2.5 rounded-full bg-current" aria-hidden />
      {label && <span className="sr-only">{label}</span>}
    </span>
  );
}
