import type { Metadata } from "next";
import { NewMonitor } from "../../../../../components/dashboard/MonitorForm";

export const metadata: Metadata = { title: "New monitor" };

export default async function NewMonitorPage({ searchParams }: { searchParams: Promise<{ project?: string | string[] }> }) {
  const { project } = await searchParams;
  return <NewMonitor projectId={typeof project === "string" ? project : undefined} />;
}
