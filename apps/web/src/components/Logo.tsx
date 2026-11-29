/**
 * Pulse mark: one ECG trace that spikes up into the tip of a blood drop and curls around its
 * base. Single stroke in currentColor, so it takes the text colour of wherever it sits
 * (deep red on the donor side, signal red on the console, white on the alert screen).
 */
export function Logo({
  className = "size-8",
  title = "Pulse",
  strokeWidth = 2.5,
}: {
  className?: string;
  /** Pass null when the mark sits next to a visible "Pulse" wordmark. */
  title?: string | null;
  strokeWidth?: number;
}) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      role={title ? "img" : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title && <title>{title}</title>}
      <path d="M2 19.5h4.5l1.5-2.5 1.8 5.5L16 3c3.6 5 9 10.6 9 16.8a9 9 0 0 1-17.6 2.7" />
    </svg>
  );
}

export function Wordmark({ className = "text-blood" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-semibold tracking-tight ${className}`}>
      <Logo className="size-7" title={null} />
      <span className="text-lg">Pulse</span>
    </span>
  );
}
