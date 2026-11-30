import { RoleGate } from "@/components/RoleGate";
import { DonorAlertTakeover } from "@/lib/realtime";

export default function DonorLayout({ children }: LayoutProps<"/donor">) {
  return (
    <RoleGate role="DONOR">
      <DonorAlertTakeover />
      {children}
    </RoleGate>
  );
}
