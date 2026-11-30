import { RoleGate } from "@/components/RoleGate";

export default function AdminLayout({ children }: LayoutProps<"/admin">) {
  return (
    <RoleGate role="ADMIN" tone="dark">
      {children}
    </RoleGate>
  );
}
