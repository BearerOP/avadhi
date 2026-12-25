"use client";

import { useEffect } from "react";
import { useParams } from "next/navigation";
import { useApi } from "./use-data";

export type OrgRole = "OWNER" | "ADMIN" | "MEMBER";
export type TeamRole = "LEAD" | "RESPONDER" | "VIEWER";

export interface TeamDto {
  id: string;
  name: string;
  role: TeamRole | null;
  canOperate: boolean;
  canManage: boolean;
}

export interface OrgDto {
  slug: string;
  name: string;
  role: OrgRole;
  canManage: boolean;
  teams: TeamDto[];
}

export interface PeopleDto {
  me: string;
  canManage: boolean;
  canOwn: boolean;
  members: { id: string; name: string | null; email: string; image: string | null; role: OrgRole; joinedAt: string }[];
  teams: { id: string; name: string; canManage: boolean; projects: number; statusPages: number; members: { id: string; role: TeamRole }[] }[];
  invitations: {
    id: string;
    email: string;
    orgRole: OrgRole;
    teamRole: TeamRole;
    team: string | null;
    invitedBy: string | null;
    sentAt: string;
    expiresAt: string;
    /** False when this person may not send it again or withdraw it. */
    canManage?: boolean;
  }[];
}

export type UsageKey = "monitors" | "members" | "teams" | "statusPages" | "emails";
export type UsageDto = Record<UsageKey, { used: number; limit: number }>;

/** Shares of the day's emails: from the first on, only outages are still sent. */
export const MAILS_LOW = 0.8;

export const ORG_ROLES: { value: OrgRole; label: string; hint: string }[] = [
  { value: "MEMBER", label: "Member", hint: "Sees only the teams they are in." },
  { value: "ADMIN", label: "Admin", hint: "Manages every team, its people and settings." },
  { value: "OWNER", label: "Owner", hint: "An admin who also decides who the owners are." },
];

export const TEAM_ROLES: { value: TeamRole; label: string; hint: string }[] = [
  { value: "LEAD", label: "Lead", hint: "Invites people and sets their roles." },
  { value: "RESPONDER", label: "Responder", hint: "Is alerted, and manages monitors and incidents." },
  { value: "VIEWER", label: "Viewer", hint: "Looks, and changes nothing." },
];

export const orgRoleName = (role: OrgRole) => ORG_ROLES.find((entry) => entry.value === role)!.label;
export const teamRoleName = (role: TeamRole) => TEAM_ROLES.find((entry) => entry.value === role)!.label;

export const useOrgs = () => useApi<OrgDto[]>("/org");

/** The organization in the address, /o/<slug>/…; null on pages outside one. */
export function useOrgSlug(): string | null {
  const params = useParams<{ org?: string }>();
  return typeof params?.org === "string" ? params.org : null;
}

export function useOrg(): OrgDto | undefined {
  const slug = useOrgSlug();
  return useOrgs().data?.find((org) => org.slug === slug);
}

/** A path inside the current organization. */
export function useOrgPath() {
  const slug = useOrgSlug();
  return (path = "") => `/o/${slug}${path}`;
}

// Which organization to open when an address does not say.
const LAST_KEY = "avadhi:org";

export function useRememberOrg(slug: string | null | undefined) {
  useEffect(() => {
    if (!slug) return;
    try {
      localStorage.setItem(LAST_KEY, slug);
    } catch {
      // Not remembered; the oldest one opens next time.
    }
  }, [slug]);
}

export function pickOrg(orgs: OrgDto[]): OrgDto | undefined {
  let last: string | null = null;
  try {
    last = localStorage.getItem(LAST_KEY);
  } catch {
    // Falls through to the oldest one.
  }
  return orgs.find((org) => org.slug === last) ?? orgs[0];
}
