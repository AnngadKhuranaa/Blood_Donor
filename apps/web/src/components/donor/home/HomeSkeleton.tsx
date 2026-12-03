/** Placeholders in the shape of each home section, so nothing jumps when data lands. */

const bar = "rounded-full bg-ink/7";

export function GreetingSkeleton() {
  return (
    <div aria-hidden className="flex animate-pulse flex-col gap-5">
      <div className="flex items-start justify-between">
        <div className="flex flex-col gap-2">
          <span className={`h-4 w-28 ${bar}`} />
          <span className={`h-8 w-36 ${bar}`} />
        </div>
        <span className="size-16 rounded-2xl bg-ink/7" />
      </div>
      <span className="h-[84px] rounded-3xl bg-white/70" />
    </div>
  );
}

export function RingSkeleton() {
  return (
    <div aria-hidden className="flex animate-pulse items-center gap-5 rounded-3xl bg-white/70 p-5">
      <span className="size-[116px] shrink-0 rounded-full border-[10px] border-ink/7" />
      <div className="flex flex-1 flex-col gap-2">
        <span className={`h-5 w-3/4 ${bar}`} />
        <span className={`h-3.5 w-full ${bar}`} />
        <span className={`h-3.5 w-2/3 ${bar}`} />
      </div>
    </div>
  );
}

export function CardSkeleton({ lines = 3, tall = false }: { lines?: number; tall?: boolean }) {
  return (
    <div aria-hidden className={`flex animate-pulse flex-col gap-3 rounded-3xl bg-white/70 p-5 ${tall ? "min-h-48" : ""}`}>
      <span className={`h-5 w-1/2 ${bar}`} />
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className={`h-3.5 ${i === lines - 1 ? "w-2/3" : "w-full"} ${bar}`} />
      ))}
    </div>
  );
}
