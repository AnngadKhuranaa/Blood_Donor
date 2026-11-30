"use client";

import { useState } from "react";
import { URGENCY_LABEL, localDateTimeInput } from "@/lib/format";
import { BLOOD_GROUPS, type BloodGroup, type CreateRequestInput, type Urgency } from "@/lib/types";
import { cinput } from "./console/ui";
import { input as linput } from "./ui";

/**
 * Patient / blood / urgency / timing fields for a blood request, shared by the hospital console
 * (dark) and the family form (light). Uncontrolled: read them back with readRequestFields().
 * The API re-validates everything (Zod); these are just helpful browser-side checks.
 */

const URGENCY_HINT: Record<Urgency, string> = {
  CRITICAL: "Life-threatening. Wider search every 5 min.",
  HIGH: "Needed today.",
  NORMAL: "Planned, within days.",
};

const URGENCY_CHECKED: Record<Urgency, { dark: string; light: string }> = {
  CRITICAL: { dark: "has-checked:ring-critical has-checked:bg-critical/15", light: "has-checked:ring-blood has-checked:bg-blood-soft" },
  HIGH: { dark: "has-checked:ring-high has-checked:bg-high/15", light: "has-checked:ring-high has-checked:bg-high/15" },
  NORMAL: { dark: "has-checked:ring-normal has-checked:bg-normal/15", light: "has-checked:ring-ink/40 has-checked:bg-ink/5" },
};

export function RequestFields({ tone }: { tone: "dark" | "light" }) {
  const dark = tone === "dark";
  const field = dark ? cinput : linput;
  const label = `flex flex-col gap-1.5 text-sm font-medium ${dark ? "text-console-text" : ""}`;
  const muted = dark ? "text-console-muted" : "text-ink-muted";
  const chip = dark
    ? "ring-console-border hover:bg-console-raised has-checked:bg-critical has-checked:text-white has-checked:ring-critical"
    : "ring-line hover:bg-cream-deep has-checked:bg-blood has-checked:text-white has-checked:ring-blood";
  // Default/min computed once on mount (client-only screens), so the inputs stay stable.
  const [times] = useState(() => ({ initial: localDateTimeInput(6), min: localDateTimeInput(0), max: localDateTimeInput(7 * 24) }));

  return (
    <div className="flex flex-col gap-5">
      <fieldset>
        <legend className={`text-sm font-medium ${dark ? "text-console-text" : ""}`}>Blood group needed</legend>
        <div className="mt-2 grid grid-cols-4 gap-2">
          {BLOOD_GROUPS.map((g: BloodGroup) => (
            <label
              key={g}
              className={`flex h-12 cursor-pointer items-center justify-center rounded-lg text-lg font-bold ring-1 transition has-focus-visible:outline-2 has-focus-visible:outline-current ${chip}`}
            >
              <input type="radio" name="bloodGroup" value={g} required className="sr-only" />
              {g}
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className={`text-sm font-medium ${dark ? "text-console-text" : ""}`}>Urgency</legend>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          {(["CRITICAL", "HIGH", "NORMAL"] as const).map((u) => (
            <label
              key={u}
              className={`flex cursor-pointer flex-col gap-0.5 rounded-lg px-3 py-2.5 ring-1 transition has-focus-visible:outline-2 has-focus-visible:outline-current ${
                dark ? "ring-console-border hover:bg-console-raised" : "ring-line hover:bg-cream-deep"
              } ${URGENCY_CHECKED[u][tone]}`}
            >
              <input type="radio" name="urgency" value={u} required defaultChecked={u === "HIGH"} className="sr-only" />
              <span className="text-sm font-semibold">{URGENCY_LABEL[u]}</span>
              <span className={`text-xs ${muted}`}>{URGENCY_HINT[u]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-3">
        <label className={label}>
          Patient initials
          <input
            name="patientInitials"
            required
            maxLength={8}
            pattern="[A-Za-z. ]{1,8}"
            placeholder="R.K."
            autoComplete="off"
            className={`${field} uppercase`}
          />
          <span className={`text-xs font-normal ${muted}`}>Initials only, never full names.</span>
        </label>
        <label className={label}>
          Units needed
          <input name="unitsNeeded" type="number" required min={1} max={10} defaultValue={1} className={`${field} font-mono`} />
        </label>
        <label className={label}>
          Needed by
          <input
            name="neededBy"
            type="datetime-local"
            required
            defaultValue={times.initial}
            min={times.min}
            max={times.max}
            className={field}
          />
        </label>
      </div>

      <label className={label}>
        Notes for donors who accept <span className={`font-normal ${muted}`}>(optional)</span>
        <textarea
          name="notes"
          rows={3}
          maxLength={500}
          placeholder="e.g. Come to the blood bank, ground floor, Gate 2"
          className={field}
        />
      </label>
    </div>
  );
}

/** FormData -> API body. neededBy is entered in local time and sent as an ISO instant. */
export function readRequestFields(form: FormData): CreateRequestInput {
  const notes = String(form.get("notes") ?? "").trim();
  return {
    patientInitials: String(form.get("patientInitials")).trim().toUpperCase(),
    bloodGroup: String(form.get("bloodGroup")) as BloodGroup,
    unitsNeeded: Number(form.get("unitsNeeded")),
    urgency: String(form.get("urgency")) as Urgency,
    neededBy: new Date(String(form.get("neededBy"))).toISOString(),
    ...(notes && { notes }),
  };
}
