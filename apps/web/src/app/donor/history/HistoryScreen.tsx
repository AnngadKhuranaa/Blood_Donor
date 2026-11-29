"use client";

import { Card, ErrorNote, btn, errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDate, formatDay } from "@/lib/format";
import { useLoad } from "@/lib/useLoad";
import Link from "next/link";
import { DonorHeader } from "../DonorHeader";

export function HistoryScreen() {
  const donations = useLoad(api.donor.donations);
  const profile = useLoad(api.donor.profile);
  const list = donations.data;
  const againOn = profile.data?.eligibility.eligibleAgainOn;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-5 px-4 py-5 sm:px-6 sm:py-8">
      <DonorHeader />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Your donations</h1>
        {list && list.length > 0 && (
          <p className="mt-1 text-ink-muted">
            {list.length === 1 ? "One donation" : `${list.length} donations`} through Pulse. Thank you.
          </p>
        )}
      </div>

      {againOn && (
        <Card className="bg-cream-deep shadow-none">
          <p className="font-semibold">Eligible again on {formatDay(againOn, { year: true })}</p>
          <p className="text-sm text-ink-muted">We&apos;ll start sending you alerts again from that day.</p>
        </Card>
      )}

      {donations.error ? (
        <ErrorNote>{errorMessage(donations.error)}</ErrorNote>
      ) : !list ? (
        <div className="h-40 animate-pulse rounded-3xl bg-white/60" role="status" aria-label="Loading donations" />
      ) : list.length === 0 ? (
        <Card className="flex flex-col items-start gap-3">
          <p className="font-semibold">No donations yet</p>
          <p className="text-sm text-ink-muted">
            When a hospital records your donation, it shows up here with the date and place.
          </p>
          <Link href="/donor" className={btn.secondary}>
            Back home
          </Link>
        </Card>
      ) : (
        <Card className="p-0 sm:p-0">
          <ol className="divide-y divide-line">
            {list.map((d) => (
              <li key={d.id} className="flex items-center gap-4 px-5 py-4 sm:px-6">
                <span className="flex size-11 shrink-0 items-center justify-center rounded-full bg-blood-soft text-blood">
                  <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden>
                    <path d="M12 2.5c2.9 4 7 8.4 7 12.6a7 7 0 0 1-14 0c0-4.2 4.1-8.6 7-12.6Z" />
                  </svg>
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{d.hospital.name}</p>
                  <p className="text-sm text-ink-muted">{d.hospital.city}</p>
                </div>
                <time dateTime={d.donatedAt} className="tabular text-sm font-medium text-ink-muted">
                  {formatDate(d.donatedAt)}
                </time>
              </li>
            ))}
          </ol>
        </Card>
      )}
    </main>
  );
}
