import type { Metadata } from "next";
import StatusPageEditor from "../../../../../components/status/StatusPageEditor";

export const metadata: Metadata = { title: "Status pages" };

export default function StatusSettingsPage() {
  return <StatusPageEditor />;
}
