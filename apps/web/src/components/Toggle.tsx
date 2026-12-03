"use client";

/** Accessible on/off switch. The state is also spelled out in the visible label by callers. */
export function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
  size = "md",
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
  /** "lg": the donor home availability switch, a 44px touch target. */
  size?: "md" | "lg";
}) {
  const lg = size === "lg";
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex shrink-0 items-center rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blood disabled:opacity-60 ${
        lg ? "h-11 w-[76px]" : "h-8 w-14"
      } ${checked ? "bg-fulfilled-ink" : "bg-ink/20"}`}
    >
      <span
        aria-hidden
        className={`inline-block rounded-full bg-white shadow transition-transform ${
          lg ? `size-9 ${checked ? "translate-x-9" : "translate-x-1"}` : `size-6 ${checked ? "translate-x-7" : "translate-x-1"}`
        }`}
      />
    </button>
  );
}
