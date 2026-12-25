"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { api } from "../../lib/api";
import { pickOrg, useOrgs } from "../../lib/org";
import { button } from "../ui/styles";
import CenterCard from "./CenterCard";

export default function GoToOrg({ target }: { target: string | null }) {
  const router = useRouter();
  const { data: orgs, error, isValidating, mutate } = useOrgs();

  useEffect(() => {
    if (!orgs) return;
    const org = pickOrg(orgs);
    if (!org) {
      // Only a fresh answer says that there really is none yet.
      if (!isValidating) router.replace("/setup");
      return;
    }
    if (!target) return router.replace(`/o/${org.slug}`);
    if (target === "status") return router.replace(`/o/${org.slug}/status`);
    let gone = false;
    api<{ org: string }>(`/website/${encodeURIComponent(target)}/place`).then(
      (place) => !gone && router.replace(`/o/${place.org}/m/${target}`),
      () => !gone && router.replace(`/o/${org.slug}`)
    );
    return () => {
      gone = true;
    };
  }, [orgs, isValidating, target, router]);

  if (error && !orgs) {
    return (
      <CenterCard>
        <p className="text-sm">{error.message}</p>
        <button type="button" className={`${button.secondary} mt-4`} onClick={() => mutate()}>
          Try again
        </button>
      </CenterCard>
    );
  }
  return <main className="flex-1" aria-busy="true" />;
}
