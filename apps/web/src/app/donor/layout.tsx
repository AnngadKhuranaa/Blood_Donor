import { RoleGate } from "@/components/RoleGate";
import { DonorAlertTakeover } from "@/lib/realtime";
import { PushTokenSync } from "./PushTokenSync";

export default function DonorLayout({ children }: LayoutProps<"/donor">) {
  return (
    <RoleGate role="DONOR">
      <DonorAlertTakeover />
      <PushTokenSync />
      {children}
    </RoleGate>
  );
}
