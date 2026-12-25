import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import OrgSettings from "../../../../../../components/org/OrgSettings";

const TITLES = { overview: "Settings", general: "General", teams: "Teams", members: "Members", usage: "Usage", audit: "Audit log" };
type Key = keyof typeof TITLES;
type Props = { params: Promise<{ org: string; section: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: TITLES[(await params).section as Key] ?? "Settings" };
}

export default async function SettingsSectionPage({ params }: Props) {
  const { org, section } = await params;
  // Alerts moved to the page of each team.
  if (section === "alerts") redirect(`/o/${org}/settings/teams`);
  if (!Object.hasOwn(TITLES, section)) notFound();
  return <OrgSettings section={section as Key} />;
}
