"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { btn } from "@/components/ui";
import { getPushState, requestPushToken, syncPushToken, type PushState } from "@/lib/push";
import type { DonorProfile } from "@/lib/types";

/**
 * Shown only when something that stops Pulse reaching the donor is missing. Push counts only
 * where it can work (configured, supported); "denied" explains how to unblock it.
 * `primary`: no live alert is competing, so the first action here is the screen's red button.
 */
export function ProfilePrompt({
  profile,
  phone,
  primary,
  onChanged,
}: {
  profile: DonorProfile;
  phone: string;
  primary: boolean;
  onChanged: () => void;
}) {
  const [push, setPush] = useState<PushState | null>(null);
  const [asking, setAsking] = useState(false);

  useEffect(() => {
    let live = true;
    void getPushState()
      .catch((): PushState => "unsupported")
      .then((s) => live && setPush(s));
    return () => {
      live = false;
    };
  }, []);

  async function enablePush() {
    setAsking(true);
    try {
      const { state } = await requestPushToken();
      setPush(state);
      await syncPushToken();
      onChanged();
    } finally {
      setAsking(false);
    }
  }

  const pushApplies = push === "default" || push === "denied" || (push === "granted" && !profile.pushEnabled);
  const items = [
    { key: "location", done: profile.location !== null, label: "Location", why: "So hospitals near you can find you." },
    ...(pushApplies || profile.pushEnabled
      ? [
          {
            key: "push",
            done: profile.pushEnabled,
            label: "Notifications",
            why:
              push === "denied"
                ? "Blocked in this browser. Allow notifications for Pulse in site settings."
                : "Get alerts even when Pulse is closed.",
          },
        ]
      : []),
    { key: "phone", done: phone.trim() !== "", label: "Phone number", why: "Hospitals call you once you accept." },
  ];
  const missing = items.filter((i) => !i.done);
  if (push === null || missing.length === 0) return null;

  const firstMissing = missing[0]!.key;
  const actionClass = (key: string) =>
    `${primary && key === firstMissing ? btn.primary : btn.secondary} min-h-10 shrink-0 px-4 text-sm whitespace-nowrap`;

  return (
    <section aria-labelledby="finish-profile" className="flex flex-col gap-4 rounded-3xl bg-cream-deep p-5 ring-1 ring-line">
      <div>
        <h2 id="finish-profile" className="text-lg font-semibold">
          Finish your profile
        </h2>
        <p className="text-sm text-ink-muted">
          {items.length - missing.length} of {items.length} done. Each one helps Pulse reach you when it matters.
        </p>
      </div>
      <ul className="flex flex-col gap-3">
        {items.map((i) => (
          <li key={i.key} className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <span
                className={`mt-1.5 size-2.5 shrink-0 rounded-full ${i.done ? "bg-fulfilled" : "border-2 border-ink/40"}`}
                aria-hidden
              />
              <div className="min-w-0">
                <p className={`font-semibold ${i.done ? "text-ink-muted line-through decoration-ink/30" : ""}`}>
                  {i.label}
                  <span className="sr-only">{i.done ? ": done" : ": missing"}</span>
                </p>
                {!i.done && <p className="text-sm text-ink-muted">{i.why}</p>}
              </div>
            </div>
            {!i.done && i.key === "location" && (
              <Link href="/donor/onboarding" className={actionClass("location")}>
                Add
              </Link>
            )}
            {!i.done && i.key === "push" && push === "default" && (
              <button type="button" onClick={enablePush} disabled={asking} className={actionClass("push")}>
                {asking ? "Asking…" : "Turn on"}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
