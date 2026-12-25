"use client";

import Link from "next/link";
import { useOrgSlug, useOrgs, useRememberOrg } from "../../lib/org";
import Logo from "../layout/Logo";
import { button } from "../ui/styles";
import CenterCard from "./CenterCard";

/**
 * Shows an organization's pages to its people. The pages draw their own
 * placeholders, so they render while the list is still loading; the API
 * refuses anyone else whatever is on screen.
 */
export default function OrgGate({ children }: { children: React.ReactNode }) {
  const slug = useOrgSlug();
  const { data: orgs, isValidating } = useOrgs();
  const known = orgs?.some((org) => org.slug === slug);
  useRememberOrg(known ? slug : null);

  // A saved copy can be older than an invitation just accepted, so only a
  // fresh answer turns someone away.
  if (orgs && !known && !isValidating) {
    return (
      <CenterCard>
        <Logo className="mb-5 size-7" />
        <h1 className="text-lg font-semibold tracking-tight text-balance">You are not in this organization</h1>
        <p className="mt-1 text-sm text-muted-foreground text-pretty">It may have been renamed or deleted, or your place in it was removed. An owner or admin can invite you again.</p>
        <Link href="/dashboard" className={`${button.primary} mt-5`}>
          {orgs.length ? "Go to my organization" : "Create an organization"}
        </Link>
      </CenterCard>
    );
  }
  return <>{children}</>;
}
