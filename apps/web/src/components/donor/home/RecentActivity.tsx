import Link from "next/link";
import { Card } from "@/components/ui";
import type { DonorActivityKind, DonorStats } from "@/lib/types";

const LABEL: Record<DonorActivityKind, string> = {
  ALERTED: "Alerted",
  ACCEPTED: "Accepted",
  DECLINED: "Declined",
  ARRIVED: "Checked in",
  DONATED: "Donated",
  NO_SHOW: "Marked no-show",
  COVERED: "Covered by others",
};

/** "3 Dec", plus the year only when it isn't this year. */
function formatShortDate(iso: string): string {
  const d = new Date(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }) }).format(d);
}

/** Dot colour carries meaning (and the label says it): donated green, committed dark, the rest muted. */
const DOT: Record<DonorActivityKind, string> = {
  ALERTED: "border-2 border-ink/40 bg-white",
  ACCEPTED: "bg-ink",
  DECLINED: "bg-ink/25",
  ARRIVED: "bg-ink",
  DONATED: "bg-fulfilled",
  NO_SHOW: "bg-ink/25",
  COVERED: "bg-ink/25",
};

export function RecentActivity({ activity }: { activity: DonorStats["activity"] }) {
  if (activity.length === 0) {
    return (
      <Card className="flex flex-col gap-1">
        <p className="font-semibold">Nothing yet</p>
        <p className="text-sm text-ink-muted">When a hospital near you needs your blood group, the alert and your answer show up here.</p>
      </Card>
    );
  }

  return (
    <Card className="px-0 py-2 sm:px-0 sm:py-2">
      <ol className="relative">
        {activity.map((a, i) => {
          const text = (
            <>
              <span className="relative flex w-4 shrink-0 justify-center self-stretch" aria-hidden>
                {i < activity.length - 1 && <span className="absolute top-4 bottom-[-14px] w-px bg-line" />}
                <span className={`relative mt-1.5 size-2.5 rounded-full ${DOT[a.kind]}`} />
              </span>
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="flex items-baseline justify-between gap-3">
                  <span className="font-semibold">{LABEL[a.kind]}</span>
                  <time dateTime={a.at} className="shrink-0 text-sm text-ink-muted tabular-nums">
                    {formatShortDate(a.at)}
                  </time>
                </span>
                <span className="truncate text-sm text-ink-muted">
                  {a.bloodGroup ? `${a.bloodGroup} · ` : ""}
                  {a.hospitalName}
                </span>
              </span>
            </>
          );
          // Responses open the request (donors can see requests they were alerted for).
          const linkable = a.requestId && a.key.startsWith("response:");
          return (
            <li key={a.key}>
              {linkable ? (
                <Link href={`/donor/requests/${a.requestId}`} className="flex gap-3 px-5 py-2.5 text-[15px] hover:bg-cream">
                  {text}
                </Link>
              ) : (
                <div className="flex gap-3 px-5 py-2.5 text-[15px]">{text}</div>
              )}
            </li>
          );
        })}
      </ol>
    </Card>
  );
}
