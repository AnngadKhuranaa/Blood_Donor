"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Tabular counter that counts up/down to a new value and flashes when it changes, so a
 * live change on the dashboard catches the eye. Jumps straight there with reduced motion.
 */
export function AnimatedCounter({
  value,
  label,
  className = "text-console-text",
  size = "md",
}: {
  value: number;
  label: string;
  className?: string;
  size?: "md" | "lg";
}) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);

  useEffect(() => {
    const start = from.current;
    from.current = value;
    if (start === value) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = 500;
    const t0 = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = reduce ? 1 : Math.min(1, (t - t0) / duration);
      setShown(Math.round(start + (value - start) * (1 - (1 - p) ** 3)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);

  return (
    // key: remounting on change restarts the flash animation.
    <div key={value} className="counter-flash rounded-lg px-2 py-1.5">
      <div
        className={`font-mono font-semibold tabular-nums ${size === "lg" ? "text-3xl" : "text-2xl"} ${className}`}
        aria-hidden
      >
        {shown}
      </div>
      <div className="text-xs font-medium uppercase tracking-wide text-console-muted">{label}</div>
      {/* Screen readers get the final value, not every frame. */}
      <span className="sr-only">
        {label}: {value}
      </span>
    </div>
  );
}
