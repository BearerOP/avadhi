import type { Metadata } from "next";
import ServiceList from "../../../../components/dashboard/ServiceList";

export const metadata: Metadata = { title: "Monitors" };

export default function MonitorsPage() {
  return <ServiceList />;
}
