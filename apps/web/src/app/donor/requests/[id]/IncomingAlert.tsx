"use client";

import { useEffect, useRef, useState } from "react";
import { EcgLine } from "@/components/EcgLine";
import { Logo } from "@/components/Logo";
import { PulseDot } from "@/components/PulseDot";
import { UrgencyBadge } from "@/components/UrgencyBadge";
import { ErrorNote, errorMessage } from "@/components/ui";
import { api, isApiError } from "@/lib/api";
import { formatDistance, timeUntil, unitsLabel } from "@/lib/format";
import type { DonorRequest } from "@/lib/types";

/**
 * Full-bleed red takeover with a heartbeat trace: the one moment the donor side looks like an
 * emergency (SPEC section 10). Shows only what the donor needs to decide; the hospital's
 * address and phone come back from the accept call.
 */
export function IncomingAlert({
  request,
  onAccepted,
  onStale,
}: {
  request: DonorRequest;
  onAccepted: (r: DonorRequest) => void;
  /** Refetch: the request changed under us (covered, declined elsewhere). */
  onStale: () => void;
}) {
  const [pending, setPending] = useState<"accept" | "decline" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // Move screen-reader and keyboard focus into the takeover.
  useEffect(() => heading.current?.focus(), []);

  async function accept() {
    setPending("accept");
    setError(null);
    try {
      onAccepted(await api.requests.accept(request.id));
    } catch (err) {
      // Covered while deciding: the refetch shows the "already covered" screen.
      if (isApiError(err, "ALREADY_COVERED") || isApiError(err, "CONFLICT")) return onStale();
      // NOT_ELIGIBLE / ALREADY_COMMITTED carry a human message from the API.
      setError(errorMessage(err));
      setPending(null);
    }
  }

  async function decline() {
    setPending("decline");
    setError(null);
    try {
      await api.requests.decline(request.id);
      onStale();
    } catch (err) {
      setError(errorMessage(err));
      setPending(null);
    }
  }

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="alert-title"
      aria-describedby="alert-details"
      className="fixed inset-0 z-50 overflow-y-auto bg-blood text-white"
    >
      <div className="mx-auto flex min-h-full w-full max-w-md flex-col px-5 pt-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between">
          <span className="inline-flex items-center gap-2 font-semibold">
            <Logo className="size-6" title={null} /> Pulse
          </span>
          <UrgencyBadge urgency={request.urgency} tone="inverse" live />
        </div>

        <EcgLine className="mt-6 -mx-5 h-16 w-[calc(100%+2.5rem)] text-white" />

        <div className="mt-4 flex flex-col items-center gap-4 text-center">
          <p className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-white/85">
            <PulseDot className="text-white" /> Urgent blood request
          </p>
          <h1 id="alert-title" ref={heading} tabIndex={-1} className="text-3xl font-bold tracking-tight outline-none">
            Someone nearby needs you
          </h1>
          <div
            className="flex size-32 items-center justify-center rounded-full bg-white text-5xl font-black text-blood shadow-lift motion-safe:animate-heartbeat"
            aria-label={`${request.bloodGroup} blood needed`}
          >
            {request.bloodGroup}
          </div>
        </div>

        <dl id="alert-details" className="mt-6 grid grid-cols-2 gap-3 text-left">
          <Detail label="Hospital" wide>
            {request.hospital.name}
            <span className="block text-sm font-normal text-white/80">{request.hospital.city}</span>
          </Detail>
          <Detail label="Distance">{formatDistance(request.distanceKm)}</Detail>
          <Detail label="Needed">{unitsLabel(request.unitsNeeded)}</Detail>
          <Detail label="Needed by" wide>
            {timeUntil(request.neededBy)}
          </Detail>
        </dl>

        <div className="mt-auto flex flex-col gap-3 pt-8">
          {error && <ErrorNote tone="inverse">{error}</ErrorNote>}
          <button
            type="button"
            onClick={accept}
            disabled={pending !== null}
            className="min-h-14 rounded-full bg-white text-lg font-bold text-blood shadow-lift transition hover:bg-cream focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-70"
          >
            {pending === "accept" ? "Confirming…" : "I can donate"}
          </button>
          <button
            type="button"
            onClick={decline}
            disabled={pending !== null}
            className="min-h-12 rounded-full font-semibold text-white ring-1 ring-white/50 transition hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white disabled:opacity-70"
          >
            {pending === "decline" ? "Letting them know…" : "Not this time"}
          </button>
          <p className="text-center text-xs text-white/80">
            The hospital sees your name and phone only if you say you can donate.
          </p>
        </div>
      </div>
    </div>
  );
}

function Detail({ label, wide = false, children }: { label: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <div className={`rounded-2xl bg-white/10 px-4 py-3 ring-1 ring-white/15 ${wide ? "col-span-2" : ""}`}>
      <dt className="text-xs font-medium uppercase tracking-wide text-white/75">{label}</dt>
      <dd className="tabular mt-0.5 font-semibold">{children}</dd>
    </div>
  );
}
