import type { Metadata } from "next";
import ControlPanel from "@/components/panel/ControlPanel";

export const metadata: Metadata = { title: "SafeDebit · Control Panel" };

export default function PanelPage() {
  return <ControlPanel />;
}
