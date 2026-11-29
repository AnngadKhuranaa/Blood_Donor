import { Suspense } from "react";
import { FullScreenLoader } from "@/components/ui";
import { RequestScreen } from "./RequestScreen";

// Rendered after DonorGate's client-side session check: see app/donor/page.tsx.
export const instant = false;

// The id is only known at request time, so the client's useParams() needs a Suspense boundary
// (cacheComponents is on).
export default function DonorRequestPage() {
  return (
    <Suspense fallback={<FullScreenLoader />}>
      <RequestScreen />
    </Suspense>
  );
}
