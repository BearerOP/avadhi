import type { Metadata } from "next";
import RequireSession from "../../../../components/auth/RequireSession";
import GoToOrg from "../../../../components/org/GoToOrg";

export const metadata: Metadata = { title: "Dashboard" };

// Addresses from before organizations: /dashboard, /dashboard/status and
// /dashboard/<monitor>. Each leads to its place in an organization now.
export default async function DashboardPage({ params }: { params: Promise<{ path?: string[] }> }) {
  const { path } = await params;
  return (
    <RequireSession>
      <GoToOrg target={path?.[0] ?? null} />
    </RequireSession>
  );
}
