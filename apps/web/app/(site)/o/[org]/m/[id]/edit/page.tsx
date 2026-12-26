import type { Metadata } from "next";
import { EditMonitor } from "../../../../../../../components/dashboard/MonitorForm";

export const metadata: Metadata = { title: "Configure monitor" };

export default async function EditMonitorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <EditMonitor id={id} />;
}
