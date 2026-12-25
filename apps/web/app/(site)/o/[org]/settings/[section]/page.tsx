import type { Metadata } from "next";
import { notFound } from "next/navigation";
import OrgSettings from "../../../../../../components/org/OrgSettings";
import { isSection } from "../../../../../../components/org/sections";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsSectionPage({ params }: { params: Promise<{ section: string }> }) {
  const { section } = await params;
  if (!isSection(section)) notFound();
  return <OrgSettings section={section} />;
}
