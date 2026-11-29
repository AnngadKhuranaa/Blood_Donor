import { OnboardingScreen } from "./OnboardingScreen";

// Everything under /donor renders after a client-side session check (DonorGate): the auth
// cookies belong to the API origin, so the Next server cannot read them. There is no server
// content to validate for instant navigation, so opt this segment out of that dev check.
export const instant = false;

export default function DonorOnboardingPage() {
  return <OnboardingScreen />;
}
