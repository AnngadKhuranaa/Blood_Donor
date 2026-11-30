"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Logo } from "@/components/Logo";
import { useUser } from "@/components/RoleGate";
import { ConsoleError, Panel, cbtn } from "@/components/console/ui";
import { errorMessage } from "@/components/ui";
import { api } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import type { HospitalRecord, VerificationStatus } from "@/lib/types";
import { useLoad } from "@/lib/useLoad";

const TABS: { status: VerificationStatus; label: string }[] = [
  { status: "PENDING", label: "Pending" },
  { status: "VERIFIED", label: "Verified" },
  { status: "REJECTED", label: "Rejected" },
];

/**
 * Hospital verification. A hospital can't raise requests (or confirm family requests) until an
 * admin verifies it: check the license number and call the listed phone before verifying.
 */
export function AdminScreen() {
  const user = useUser();
  const router = useRouter();
  const [tab, setTab] = useState<VerificationStatus>("PENDING");
  const list = useLoad(() => api.admin.hospitals(tab), tab);

  async function signOut() {
    await api.auth.logout().catch(() => undefined);
    router.replace("/login");
  }

  return (
    <div className="flex min-h-dvh flex-1 flex-col bg-console-bg text-console-text">
      <header className="flex items-center justify-between gap-3 border-b border-console-border bg-console-surface px-4 py-3 lg:px-8">
        <span className="inline-flex items-center gap-2 font-semibold text-critical">
          <Logo className="size-7" title={null} />
          <span className="text-lg text-console-text">
            Pulse <span className="font-normal text-console-muted">Admin</span>
          </span>
        </span>
        <div className="flex items-center gap-3 text-sm">
          <span className="hidden text-console-muted sm:inline">{user.name}</span>
          <button type="button" onClick={signOut} className={cbtn.ghost}>
            Sign out
          </button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col gap-6 px-4 py-6 lg:px-8 lg:py-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Hospital verification</h1>
            <p className="text-sm text-console-muted">
              Check the license number and call the hospital&apos;s listed number before verifying. Only verified
              hospitals can alert donors.
            </p>
          </div>
          <button type="button" onClick={list.reload} className={cbtn.secondary}>
            Refresh
          </button>
        </div>

        <div role="tablist" aria-label="Verification status" className="flex gap-1 self-start rounded-lg bg-console-surface p-1 ring-1 ring-console-border">
          {TABS.map((t) => (
            <button
              key={t.status}
              role="tab"
              type="button"
              aria-selected={tab === t.status}
              onClick={() => setTab(t.status)}
              className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${
                tab === t.status ? "bg-console-raised text-console-text" : "text-console-muted hover:text-console-text"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {list.error ? (
          <ConsoleError>{errorMessage(list.error)}</ConsoleError>
        ) : !list.data ? (
          <div className="h-40 animate-pulse rounded-xl bg-console-surface" aria-hidden />
        ) : list.data.length === 0 ? (
          <Panel>
            <p className="text-console-muted">
              {tab === "PENDING" ? "No hospitals waiting for verification." : `No ${tab.toLowerCase()} hospitals.`}
            </p>
          </Panel>
        ) : (
          <ul className="flex flex-col gap-3" role="tabpanel">
            {list.data.map((h) => (
              <HospitalRow key={h.id} hospital={h} onDone={list.reload} />
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}

function HospitalRow({ hospital: h, onDone }: { hospital: HospitalRecord; onDone: () => void }) {
  const [armed, setArmed] = useState<"verify" | "reject" | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(kind: "verify" | "reject") {
    setPending(true);
    setError(null);
    try {
      await (kind === "verify" ? api.admin.verify(h.id) : api.admin.reject(h.id));
      onDone();
    } catch (err) {
      setError(errorMessage(err));
      setPending(false);
      setArmed(null);
    }
  }

  // Allowed moves mirror the API: PENDING -> VERIFIED/REJECTED, REJECTED -> VERIFIED.
  const canVerify = h.verificationStatus !== "VERIFIED";
  const canReject = h.verificationStatus === "PENDING";

  return (
    <li className="flex flex-col gap-4 rounded-xl bg-console-surface p-4 ring-1 ring-console-border sm:p-5 lg:flex-row lg:items-center">
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{h.name}</p>
        <p className="text-sm text-console-muted">
          {h.address.includes(h.city) ? h.address : `${h.address}, ${h.city}`}
        </p>
        <dl className="mt-2 flex flex-wrap gap-x-6 gap-y-1 text-sm">
          <div>
            <dt className="inline text-console-muted">License </dt>
            <dd className="inline font-mono">{h.licenseNumber}</dd>
          </div>
          <div>
            <dt className="inline text-console-muted">Phone </dt>
            <dd className="inline">
              <a href={`tel:${h.phone.replace(/[\s-]+/g, "")}`} className="font-mono text-high hover:underline">
                {h.phone}
              </a>
            </dd>
          </div>
          <div>
            <dt className="inline text-console-muted">Registered </dt>
            <dd className="inline">{formatDateTime(h.createdAt)}</dd>
          </div>
        </dl>
        {error && (
          <div className="mt-3">
            <ConsoleError>{error}</ConsoleError>
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {armed ? (
          <>
            <button
              type="button"
              disabled={pending}
              onClick={() => act(armed)}
              className={armed === "verify" ? cbtn.success : cbtn.danger}
            >
              {pending ? "Saving…" : armed === "verify" ? `Yes, verify ${h.name}` : "Yes, reject"}
            </button>
            <button type="button" onClick={() => setArmed(null)} className={cbtn.ghost}>
              Back
            </button>
          </>
        ) : (
          <>
            {canVerify && (
              <button type="button" onClick={() => setArmed("verify")} className={cbtn.success}>
                Verify
              </button>
            )}
            {canReject && (
              <button type="button" onClick={() => setArmed("reject")} className={cbtn.danger}>
                Reject
              </button>
            )}
          </>
        )}
      </div>
    </li>
  );
}
