import { Suspense } from "react";
import { FullScreenLoader } from "@/components/ui";
import { FamilyRequestScreen } from "./FamilyRequestScreen";

// Rendered after RoleGate's client-side session check: the auth cookies belong to the API
// origin, so there is no server content to validate for instant navigation.
export const instant = false;

// useParams() on a dynamic route needs a Suspense boundary with cacheComponents.
export default function FamilyRequestPage() {
  return (
    <Suspense fallback={<FullScreenLoader />}>
      <FamilyRequestScreen />
    </Suspense>
  );
}
