"use client";

import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";

/**
 * A number that rolls up/down a few pixels when it changes: the dashboard's only counter motion.
 * Tabular figures so columns don't jitter. Screen readers get the final text only.
 */
export function RollingNumber({
  value,
  format = String,
  empty = "–",
  className = "",
}: {
  value: number | null;
  format?: (n: number) => string;
  /** Shown when value is null (no data yet). */
  empty?: string;
  className?: string;
}) {
  // Direction of the last change, tracked during render (React's "previous value" pattern).
  const [prev, setPrev] = useState(value);
  const [dir, setDir] = useState(1);
  if (value !== prev) {
    setDir((value ?? 0) >= (prev ?? 0) ? 1 : -1);
    setPrev(value);
  }

  const text = value === null ? empty : format(value);
  return (
    <span className={`relative inline-flex overflow-hidden font-mono tabular-nums ${className}`}>
      <AnimatePresence initial={false} mode="popLayout" custom={dir}>
        <motion.span
          key={text}
          custom={dir}
          variants={{
            enter: (d: number) => ({ y: d * 6, opacity: 0 }),
            center: { y: 0, opacity: 1 },
            exit: (d: number) => ({ y: d * -6, opacity: 0 }),
          }}
          initial="enter"
          animate="center"
          exit="exit"
          transition={{ duration: 0.18, ease: "easeOut" }}
        >
          {text}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
