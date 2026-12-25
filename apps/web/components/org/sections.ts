import { Building2, ChartNoAxesColumn, ScrollText, Settings, UserRound, UsersRound } from "lucide-react";
import type { OrgDto } from "../../lib/org";

export const SECTIONS = [
  { key: "overview", label: "Overview", description: "", icon: Building2 },
  { key: "general", label: "General", description: "Name, export, leaving and deleting", icon: Settings },
  { key: "teams", label: "Teams", description: "Who owns which monitors", icon: UsersRound },
  { key: "members", label: "Members", description: "People, their roles and invitations", icon: UserRound },
  { key: "usage", label: "Usage", description: "Monitors, people and emails, with their limits", icon: ChartNoAxesColumn },
  { key: "audit", label: "Audit log", description: "Who changed what, and when", icon: ScrollText },
] as const;

export type Section = (typeof SECTIONS)[number]["key"];

/** The sections this person can open, the overview first. */
export const sectionsFor = (org: OrgDto | undefined) => SECTIONS.filter((section) => section.key !== "audit" || org?.canManage);
