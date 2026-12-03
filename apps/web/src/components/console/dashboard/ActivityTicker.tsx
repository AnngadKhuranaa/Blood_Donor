"use client";

import { AnimatePresence, motion } from "motion/react";
import { formatClock } from "@/lib/format";

/** "on-the-way" / "arrived" / "donated" / "lost" carry colour (with the event text); the rest are grey. */
export type TickerTone = "neutral" | "on-the-way" | "arrived" | "donated" | "lost" | "system";

export interface TickerItem {
  key: string;
  at: string;
  requestId: string | null;
  bloodGroup: string | null;
  text: string;
  tone: TickerTone;
}

const DOT: Partial<Record<TickerTone, string>> = {
  "on-the-way": "bg-high",
  arrived: "bg-console-text",
  donated: "bg-fulfilled",
  lost: "bg-critical",
};

/** Newest first. Rows for a request select it (and focus the map) when clicked. */
export function ActivityTicker({
  items,
  loading,
  onSelect,
  className = "",
}: {
  items: TickerItem[];
  loading: boolean;
  onSelect: (requestId: string) => void;
  className?: string;
}) {
  return (
    <section aria-labelledby="activity" className={`flex flex-col ${className}`}>
      <header className="flex h-9 shrink-0 items-center justify-between border-b border-console-border px-3">
        <h2 id="activity" className="text-[12px] font-medium text-console-text">
          Activity
        </h2>
        <span className="text-[11px] text-console-muted">Last 24 hours</span>
      </header>
      {loading ? (
        <ul aria-hidden className="animate-pulse">
          {[0, 1, 2, 3, 4].map((i) => (
            <li key={i} className="flex h-8 items-center gap-3 border-b border-console-border px-3">
              <span className="h-2.5 w-14 rounded-xs bg-console-raised" />
              <span className="h-2.5 w-40 rounded-xs bg-console-raised" />
            </li>
          ))}
        </ul>
      ) : items.length === 0 ? (
        <p className="px-3 py-4 text-[12px] text-console-muted">Nothing in the last 24 hours. Events appear here as donors respond.</p>
      ) : (
        <ol className="min-h-0 flex-1 overflow-y-auto" aria-live="polite" aria-relevant="additions">
          <AnimatePresence initial={false}>
            {items.map((it) => (
              <motion.li
                key={it.key}
                layout="position"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2, ease: "easeOut" }}
                className="border-b border-console-border/70"
              >
                <TickerRow item={it} onSelect={onSelect} />
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
      )}
    </section>
  );
}

function TickerRow({ item, onSelect }: { item: TickerItem; onSelect: (requestId: string) => void }) {
  const body = (
    <>
      <time dateTime={item.at} className="font-mono text-console-muted tabular-nums">
        {formatClock(item.at)}
      </time>
      <span className="font-medium text-console-text">{item.bloodGroup ?? ""}</span>
      <span className={`flex min-w-0 items-center gap-2 ${item.tone === "system" ? "text-console-muted" : "text-console-text"}`}>
        {DOT[item.tone] && <span className={`size-1.5 shrink-0 rounded-full ${DOT[item.tone]}`} aria-hidden />}
        <span className="truncate">{item.text}</span>
      </span>
    </>
  );
  const cls = "grid h-8 w-full grid-cols-[60px_32px_minmax(0,1fr)] items-center gap-x-2 px-3 text-left text-[12px]";
  const requestId = item.requestId;
  return requestId ? (
    <button type="button" onClick={() => onSelect(requestId)} className={`${cls} hover:bg-console-surface`}>
      {body}
    </button>
  ) : (
    <div className={cls}>{body}</div>
  );
}
