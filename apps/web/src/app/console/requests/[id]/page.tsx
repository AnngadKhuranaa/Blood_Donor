import { Suspense } from "react";
import { RequestDetailScreen } from "./RequestDetailScreen";

// Rendered after RoleGate's client-side session check: see app/console/page.tsx.
export const instant = false;

// The id is only known at request time, so the client's useParams() needs a Suspense boundary.
export default function ConsoleRequestPage() {
  return (
    <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-console-surface" aria-hidden />}>
      <RequestDetailScreen />
    </Suspense>
  );
}
