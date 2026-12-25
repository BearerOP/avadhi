"use client";

import { signOut } from "next-auth/react";
import { Check, ChevronDown, LogOut, Plus, Settings, UserPlus } from "lucide-react";
import { clearSavedData } from "../../lib/data-cache";
import { useOrgPath, useOrgSlug, useOrgs } from "../../lib/org";
import Menu from "../ui/Menu";

export const Monogram = ({ name, className = "" }: { name: string; className?: string }) => (
  <span aria-hidden="true" className={`grid size-5 shrink-0 place-items-center rounded-md bg-brand text-[11px] font-semibold leading-none text-white dark:text-teal-950 ${className}`}>
    {([...name.trim()][0] ?? "?").toUpperCase()}
  </span>
);

/** The organization on screen: its settings, the others, and the way out. */
export default function WorkspaceMenu() {
  const slug = useOrgSlug();
  const path = useOrgPath();
  const { data: orgs } = useOrgs();
  const current = orgs?.find((org) => org.slug === slug);
  if (!orgs || !current) {
    return (
      <span className="flex h-9 flex-1 items-center gap-2 px-2" aria-hidden="true">
        <span className="size-5 rounded-md bg-foreground/10" />
        <span className="h-3.5 w-24 rounded bg-foreground/[0.07]" />
      </span>
    );
  }

  const mayInvite = current.canManage || current.teams.some((team) => team.canManage);

  return (
    <Menu
      label={`Organization: ${current.name}`}
      className="flex h-9 min-w-0 items-center gap-2 rounded-lg px-2 text-sm font-medium text-foreground outline-none transition-colors duration-150 hover:bg-foreground/[0.06] focus-visible:ring-2 focus-visible:ring-brand/50 aria-expanded:bg-foreground/[0.06]"
      items={[
        { label: "Settings", href: path("/settings/overview"), icon: <Settings />, end: <span className="max-md:hidden">G then S</span> },
        { label: mayInvite ? "Invite and manage members" : "Members", href: path("/settings/members"), icon: <UserPlus /> },
        ...orgs.map((org, index) => ({
          key: org.slug,
          label: org.name,
          href: `/o/${org.slug}`,
          icon: <Monogram name={org.name} className="size-4! rounded-[5px]! text-[9px]!" />,
          current: org.slug === current.slug,
          end: org.slug === current.slug ? <Check className="size-4 text-brand" aria-label="Current" /> : null,
          separated: index === 0,
        })),
        { key: "new-organization", label: "New organization", href: "/setup", icon: <Plus /> },
        {
          key: "log-out",
          label: "Log out",
          icon: <LogOut />,
          separated: true,
          onSelect: () => {
            clearSavedData();
            void signOut({ callbackUrl: "/" });
          },
        },
      ]}
    >
      <Monogram name={current.name} />
      <span className="truncate">{current.name}</span>
      <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Menu>
  );
}
