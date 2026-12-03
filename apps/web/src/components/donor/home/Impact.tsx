import { Card } from "@/components/ui";
import { formatDate } from "@/lib/format";
import type { DonorStats } from "@/lib/types";

const ORDINAL: Record<number, string> = { 1: "1st", 5: "5th", 10: "10th" };
const ordinal = (n: number) => ORDINAL[n] ?? `${n}th`;

/** Donations, the people-helped estimate (labelled as one) and milestone markers. */
export function Impact({ stats }: { stats: DonorStats }) {
  const next = stats.milestones.find((m) => m.reachedAt === null);
  const firstTime = stats.totalDonations === 0;

  return (
    <Card className="flex flex-col gap-5">
      {firstTime ? (
        <div className="flex flex-col gap-1">
          <p className="text-lg font-semibold">Your first donation starts here</p>
          <p className="text-sm text-ink-muted">
            When a hospital records a donation from you, it shows up here
            {stats.lastDonationAt ? `. Your last one before Pulse was on ${formatDate(stats.lastDonationAt)}.` : "."}
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-sm text-ink-muted">Donations</p>
              <p className="text-4xl font-semibold tracking-tight tabular-nums">{stats.totalDonations}</p>
            </div>
            <div>
              <p className="text-sm text-ink-muted">Last donation</p>
              <p className="mt-2 font-semibold">{stats.lastDonationAt ? formatDate(stats.lastDonationAt) : "–"}</p>
            </div>
          </div>
          <p className="border-t border-line pt-4 text-ink">
            Your donations could help up to{" "}
            <span className="font-semibold tabular-nums">{stats.peopleHelpedEstimate}</span> people.
            <span className="block text-xs text-ink-muted">
              Estimate: one donation can be split into up to {stats.peoplePerDonation} parts (red cells, plasma, platelets).
            </span>
          </p>
        </>
      )}

      <div className="flex flex-col gap-3">
        <ol className="relative grid grid-cols-3" aria-label="Donation milestones">
          {/* The line behind the markers. */}
          <span className="absolute top-[9px] right-[16.66%] left-[16.66%] h-px bg-line" aria-hidden />
          {stats.milestones.map((m) => {
            const reached = m.reachedAt !== null;
            const isNext = m === next;
            return (
              <li key={m.count} className="relative flex flex-col items-center gap-1.5 text-center">
                <span
                  className={`size-[19px] rounded-full ${
                    reached ? "bg-ink" : isNext ? "border-2 border-ink bg-white" : "border-2 border-line bg-white"
                  }`}
                  aria-hidden
                />
                <span className={`text-sm font-semibold ${reached || isNext ? "text-ink" : "text-ink-muted"}`}>
                  {ordinal(m.count)}
                </span>
                <span className="text-xs text-ink-muted">
                  {reached ? formatDate(m.reachedAt!) : isNext ? "Next" : "Ahead"}
                  <span className="sr-only">{reached ? " reached" : " not reached yet"}</span>
                </span>
              </li>
            );
          })}
        </ol>
        {next && (
          <p className="text-sm text-ink-muted">
            {next.count - stats.totalDonations === 1
              ? `One more donation to your ${ordinal(next.count)}.`
              : `${next.count - stats.totalDonations} more donations to your ${ordinal(next.count)}.`}
          </p>
        )}
      </div>
    </Card>
  );
}
