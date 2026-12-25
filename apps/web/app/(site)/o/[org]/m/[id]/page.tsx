import type { Metadata } from "next";
import ServiceView from "../../../../../../components/dashboard/ServiceView";

export const metadata: Metadata = { title: "Monitor" };

// The page itself holds no data: the browser asks the API, which answers only
// for monitors of the signed-in person's teams.
export default async function MonitorPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return <ServiceView id={id} />;
}
