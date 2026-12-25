import type { Metadata } from "next";
import RequireSession from "../../../../components/auth/RequireSession";
import ServiceView from "../../../../components/dashboard/ServiceView";

export const metadata: Metadata = { title: "Service" };

// The page itself holds no data: the browser asks the API, which answers only
// for services that belong to the signed-in user.
export default async function ServicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <RequireSession>
      <ServiceView id={id} />
    </RequireSession>
  );
}
