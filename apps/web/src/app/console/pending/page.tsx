import { PendingScreen } from "./PendingScreen";

// Rendered after RoleGate's client-side session check: see app/console/page.tsx.
export const instant = false;

export default function ConsolePendingPage() {
  return <PendingScreen />;
}
