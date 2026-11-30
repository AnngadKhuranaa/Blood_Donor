import { RoleGate } from "@/components/RoleGate";

export default function FamilyLayout({ children }: LayoutProps<"/family">) {
  return <RoleGate role="FAMILY">{children}</RoleGate>;
}
