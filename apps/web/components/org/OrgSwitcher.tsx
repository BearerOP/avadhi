"use client";

import { Check, ChevronsUpDown, Plus, Settings } from "lucide-react";
import { pickOrg, useOrgSlug, useOrgs } from "../../lib/org";
import Menu from "../ui/Menu";

/** The organization on screen, and the way to the others. */
export default function OrgSwitcher() {
  const slug = useOrgSlug();
  const { data: orgs } = useOrgs();
  const current = orgs?.find((org) => org.slug === slug) ?? (orgs && typeof window !== "undefined" ? pickOrg(orgs) : undefined);
  if (!orgs?.length || !current) return <span className="h-8 w-24 rounded-lg bg-foreground/[0.05]" aria-hidden="true" />;

  return (
    <Menu
      label={`Organization: ${current.name}`}
      className="flex h-9 min-w-0 items-center gap-1.5 rounded-lg px-2 text-sm font-medium text-foreground outline-none transition-colors duration-150 hover:bg-foreground/5 focus-visible:ring-2 focus-visible:ring-brand/50"
      items={[
        ...orgs.map((org) => ({
          label: org.name,
          href: `/o/${org.slug}`,
          current: org.slug === current.slug,
          end: org.slug === current.slug ? <Check className="size-4 text-brand" aria-hidden="true" /> : null,
        })),
        { label: "Organization settings", href: `/o/${current.slug}/settings/members`, icon: <Settings />, separated: true },
        { label: "New organization", href: "/setup", icon: <Plus /> },
      ]}
    >
      <span className="max-w-36 truncate sm:max-w-44">{current.name}</span>
      <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Menu>
  );
}
