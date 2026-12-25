import type { Metadata } from "next";
import Acknowledge from "../../../../components/incident/Acknowledge";

export const metadata: Metadata = { title: "Acknowledge incident", robots: { index: false } };

export default async function AckPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return <Acknowledge token={token} />;
}
