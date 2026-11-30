"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import type { ReactNode } from "react";
import { FullScreenLoader, btn, errorMessage } from "@/components/ui";
import { api, isApiError } from "@/lib/api";
import { useRealtimeEvents } from "@/lib/realtime";
import type { DonorRequest } from "@/lib/types";
import { useLoad } from "@/lib/useLoad";
import { AcceptedView } from "./AcceptedView";
import { IncomingAlert } from "./IncomingAlert";

/**
 * One URL per request; what the donor sees follows their response status:
 *   NOTIFIED on an OPEN request -> full-screen alert (accept / decline)
 *   ACCEPTED / ARRIVED          -> accepted view (map, call, directions)
 *   anything else               -> a short, kind outcome screen
 * Socket events for this request refetch it, so "covered" or "cancelled" shows up live.
 */
export function RequestScreen() {
  const { id } = useParams<{ id: string }>();
  const req = useLoad(() => api.requests.get(id), id);

  useRealtimeEvents((e) => {
    if (e.type !== "request:update" && e.requestId === id) req.reload();
  });

  if (req.error) {
    return isApiError(req.error, "NOT_FOUND") ? (
      <Outcome icon="?" title="This request isn't available">
        It may have been removed, or it was meant for someone else.
      </Outcome>
    ) : (
      <Outcome icon="!" title="We couldn't load this request">
        {errorMessage(req.error)}
      </Outcome>
    );
  }
  if (!req.data) return <FullScreenLoader />;
  return <ForStatus request={req.data} onChange={req.setData} onStale={req.reload} />;
}

function ForStatus({
  request,
  onChange,
  onStale,
}: {
  request: DonorRequest;
  onChange: (r: DonorRequest) => void;
  onStale: () => void;
}) {
  const { status: mine } = request.myResponse;

  if (mine === "NOTIFIED" && request.status === "OPEN") {
    return <IncomingAlert request={request} onAccepted={onChange} onStale={onStale} />;
  }
  if (mine === "ACCEPTED" || mine === "ARRIVED") return <AcceptedView request={request} />;

  if (mine === "DONATED") {
    return (
      <Outcome icon="♥" title="Thank you for donating" tone="ok">
        Your donation at {request.hospital.name} is recorded. We&apos;ll let you know when you can give again.
      </Outcome>
    );
  }
  if (mine === "DECLINED") {
    return (
      <Outcome icon="✓" title="Thanks for letting us know">
        No worries. We&apos;ve passed this on to other donors nearby.
      </Outcome>
    );
  }
  if (mine === "NO_SHOW") {
    return (
      <Outcome icon="·" title="This visit was marked as missed">
        Plans change. Thank you for responding, and we hope to see you next time.
      </Outcome>
    );
  }
  // CANCELLED_BY_SYSTEM, or still NOTIFIED on a request that has closed.
  if (request.status === "CANCELLED") {
    return (
      <Outcome icon="✓" title="The hospital closed this request">
        You don&apos;t need to go. Thank you for being ready to help.
      </Outcome>
    );
  }
  if (request.status === "EXPIRED") {
    return (
      <Outcome icon="✓" title="This request has ended">
        It&apos;s past the time the blood was needed. Thank you for being ready to help.
      </Outcome>
    );
  }
  return (
    <Outcome icon="✓" title="Already covered" tone="ok">
      Enough donors are on their way to {request.hospital.name}. Thank you for stepping up.
    </Outcome>
  );
}

function Outcome({
  icon,
  title,
  tone = "neutral",
  children,
}: {
  icon: string;
  title: string;
  tone?: "ok" | "neutral";
  children: ReactNode;
}) {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center justify-center gap-5 px-6 py-12 text-center">
      <span
        aria-hidden
        className={`flex size-16 items-center justify-center rounded-full text-2xl font-bold ${
          tone === "ok" ? "bg-fulfilled/15 text-fulfilled-ink" : "bg-blood-soft text-blood"
        }`}
      >
        {icon}
      </span>
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="text-ink-muted text-pretty">{children}</p>
      <Link href="/donor" className={btn.primary}>
        Back home
      </Link>
    </main>
  );
}
