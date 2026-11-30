import { REQUEST_STATUS_LABEL } from "@/lib/format";
import type { RequestStatus } from "@/lib/types";
import { PulseDot } from "../PulseDot";

const DARK: Record<RequestStatus, string> = {
  PENDING_VERIFICATION: "bg-high/15 text-high ring-high/40",
  OPEN: "bg-critical/15 text-critical ring-critical/40",
  FULFILLED: "bg-fulfilled/15 text-fulfilled ring-fulfilled/40",
  CANCELLED: "bg-normal/10 text-console-muted ring-console-border",
  EXPIRED: "bg-normal/10 text-console-muted ring-console-border",
  REJECTED: "bg-normal/10 text-console-muted ring-console-border",
};

const LIGHT: Record<RequestStatus, string> = {
  PENDING_VERIFICATION: "bg-high/15 text-high-ink ring-high/40",
  OPEN: "bg-blood-soft text-blood-dark ring-blood/25",
  FULFILLED: "bg-fulfilled/15 text-fulfilled-ink ring-fulfilled/40",
  CANCELLED: "bg-ink/5 text-ink-muted ring-ink/10",
  EXPIRED: "bg-ink/5 text-ink-muted ring-ink/10",
  REJECTED: "bg-ink/5 text-ink-muted ring-ink/10",
};

/** Request status as colour + text (never colour alone). Live requests get the pulse dot. */
export function StatusPill({
  status,
  tone = "dark",
  label,
}: {
  status: RequestStatus;
  tone?: "dark" | "light";
  /** Override the default label (e.g. family-friendly wording). */
  label?: string;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${
        (tone === "dark" ? DARK : LIGHT)[status]
      }`}
    >
      {status === "OPEN" ? <PulseDot className="text-current" /> : <span className="size-1.5 rounded-full bg-current" aria-hidden />}
      {label ?? REQUEST_STATUS_LABEL[status]}
    </span>
  );
}
