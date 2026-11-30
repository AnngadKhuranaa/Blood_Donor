"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { RequestFields, readRequestFields } from "@/components/RequestFields";
import { useUser } from "@/components/RoleGate";
import { ConsoleError, Panel, cbtn } from "@/components/console/ui";
import { errorMessage } from "@/components/ui";
import { api } from "@/lib/api";

export function NewRequestScreen() {
  const user = useUser();
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const verified = user.hospital?.verificationStatus === "VERIFIED";

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setPending(true);
    setError(null);
    try {
      const created = await api.requests.create(readRequestFields(new FormData(e.currentTarget)));
      router.push(`/console/requests/${created.id}`);
    } catch (err) {
      setError(errorMessage(err));
      setPending(false);
    }
  }

  return (
    <>
      <header>
        <Link href="/console" className="text-sm text-console-muted hover:text-console-text">
          ← Live requests
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">New blood request</h1>
        <p className="text-sm text-console-muted">
          Goes live immediately: compatible, eligible donors within 5 km of {user.hospital?.name ?? "your hospital"} are
          alerted first, and the search widens automatically if too few accept.
        </p>
      </header>

      <form onSubmit={onSubmit} className="max-w-3xl">
        <Panel>
          <fieldset disabled={!verified || pending} className="flex flex-col gap-6 disabled:opacity-60">
            <RequestFields tone="dark" />
            {error && <ConsoleError>{error}</ConsoleError>}
            <div className="flex flex-wrap items-center gap-3">
              <button type="submit" className={cbtn.primary}>
                {pending ? "Raising…" : "Raise request and alert donors"}
              </button>
              <Link href="/console" className={cbtn.ghost}>
                Cancel
              </Link>
              {!verified && <span className="text-sm text-high">Available once your hospital is verified.</span>}
            </div>
          </fieldset>
        </Panel>
      </form>
    </>
  );
}
