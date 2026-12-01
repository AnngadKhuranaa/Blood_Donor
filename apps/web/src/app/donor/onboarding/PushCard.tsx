"use client";

import { useEffect, useState } from "react";
import { Card, btn } from "@/components/ui";
import { getPushState, requestPushToken, type PushState } from "@/lib/push";

const COPY: Record<PushState, string> = {
  unconfigured: "While Pulse is open, urgent requests appear instantly. We also email you.",
  unsupported:
    "This browser can't show notifications. On iPhone, add Pulse to your Home Screen first. We'll still email you.",
  default: "Get a notification the moment a nearby hospital needs your blood group, even when Pulse is closed.",
  granted: "Notifications are on for this device.",
  denied: "Notifications are blocked for Pulse. Allow them in your browser's site settings, then reload.",
};

/**
 * Push permission step. The prompt is only shown from the button click: browsers ignore or
 * penalise permission prompts that aren't user-initiated. Saving the token is the parent's job:
 * on first onboarding there's no donor profile to attach it to until the form is saved.
 */
export function PushCard({ onGranted }: { onGranted: () => void }) {
  const [state, setState] = useState<PushState | null>(null);
  const [asking, setAsking] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void getPushState()
      .catch((): PushState => "unsupported")
      .then((s) => live && setState(s));
    return () => {
      live = false;
    };
  }, []);

  async function enable() {
    setAsking(true);
    setFailed(false);
    try {
      const { state: next, token } = await requestPushToken();
      setState(next);
      if (token) onGranted();
      else if (next === "granted") setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setAsking(false);
    }
  }

  return (
    <Card className="flex flex-col gap-3 bg-cream-deep shadow-none">
      <div>
        <h2 className="font-semibold">Alerts</h2>
        <p className="text-sm text-ink-muted" aria-live="polite">
          {state === null ? "Checking notification support…" : COPY[state]}
          {failed && " We couldn't register this device just now. Try again in a moment."}
        </p>
      </div>
      {state === "default" && (
        <button type="button" onClick={enable} className={btn.secondary} disabled={asking}>
          {asking ? "Waiting for your browser…" : "Turn on notifications"}
        </button>
      )}
      {state === "granted" && failed && (
        <button type="button" onClick={enable} className={btn.secondary} disabled={asking}>
          Try again
        </button>
      )}
    </Card>
  );
}
