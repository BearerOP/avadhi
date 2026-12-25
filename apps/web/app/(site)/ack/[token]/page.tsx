import type { Metadata } from "next";
import Acknowledge from "../../../../components/incident/Acknowledge";

export const metadata: Metadata = { title: "Incident", robots: { index: false }, referrer: "no-referrer" };

export default async function AckPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ away?: string }> }) {
  const [{ token }, { away }] = await Promise.all([params, searchParams]);
  return <Acknowledge token={token} away={away === "1"} />;
}
