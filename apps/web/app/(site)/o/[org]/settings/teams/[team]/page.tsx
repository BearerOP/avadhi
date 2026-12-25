import type { Metadata } from "next";
import { TeamPage } from "../../../../../../../components/org/Teams";

export const metadata: Metadata = { title: "Team" };

export default async function TeamSettingsPage({ params }: { params: Promise<{ team: string }> }) {
  return <TeamPage id={(await params).team} />;
}
