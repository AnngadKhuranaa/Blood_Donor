import { RoleGate } from "@/components/RoleGate";
import { ConsoleShell } from "./ConsoleShell";

export default function ConsoleLayout({ children }: LayoutProps<"/console">) {
  return (
    <RoleGate role="HOSPITAL_STAFF" tone="dark">
      <ConsoleShell>{children}</ConsoleShell>
    </RoleGate>
  );
}
