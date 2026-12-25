import type { Metadata } from "next";
import RequireSession from "../../../components/auth/RequireSession";
import ServiceList from "../../../components/dashboard/ServiceList";

export const metadata: Metadata = { title: "Services" };

export default function DashboardPage() {
  return (
    <RequireSession>
      <ServiceList />
    </RequireSession>
  );
}
