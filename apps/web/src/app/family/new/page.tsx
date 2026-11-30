import { NewFamilyRequestScreen } from "./NewFamilyRequestScreen";

// Rendered after RoleGate's client-side session check: the auth cookies belong to the API
// origin, so there is no server content to validate for instant navigation.
export const instant = false;

export default function NewFamilyRequestPage() {
  return <NewFamilyRequestScreen />;
}
