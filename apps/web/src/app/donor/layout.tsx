import { DonorGate } from "./DonorGate";

export default function DonorLayout({ children }: LayoutProps<"/donor">) {
  return <DonorGate>{children}</DonorGate>;
}
