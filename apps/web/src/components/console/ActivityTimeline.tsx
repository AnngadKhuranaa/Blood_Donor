import { activityText, formatTime, timeAgo } from "@/lib/format";
import type { ActivityEvent, ActivityType } from "@/lib/types";

const DOT: Record<ActivityType, string> = {
  CREATED: "bg-console-muted",
  ALERTED: "bg-critical",
  ACCEPTED: "bg-high",
  DECLINED: "bg-console-border",
  ARRIVED: "bg-console-text",
  NO_SHOW: "bg-console-border",
  DONATED: "bg-fulfilled",
  RELEASED: "bg-console-border",
  CLOSED: "bg-console-muted",
};

/** Newest first, as the API returns it. */
export function ActivityTimeline({ events }: { events: ActivityEvent[] }) {
  if (events.length === 0) return <p className="text-sm text-console-muted">No activity yet.</p>;
  return (
    <ol className="relative flex flex-col gap-4 border-l border-console-border pl-5">
      {events.map((e, i) => (
        <li key={`${e.type}-${e.at}-${i}`} className="relative">
          <span className={`absolute top-1.5 -left-[25px] size-2.5 rounded-full ring-4 ring-console-surface ${DOT[e.type]}`} aria-hidden />
          <p className="text-sm text-console-text">{activityText(e)}</p>
          <p className="text-xs text-console-muted">
            <time dateTime={e.at}>{formatTime(e.at)}</time> · {timeAgo(e.at)}
          </p>
        </li>
      ))}
    </ol>
  );
}
