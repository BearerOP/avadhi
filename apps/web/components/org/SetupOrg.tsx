"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { ApiError, send } from "../../lib/api";
import { useOrgs } from "../../lib/org";
import { BusyLabel, Field } from "../ui/controls";
import { button } from "../ui/styles";
import CenterCard from "./CenterCard";

/** Names a new organization: the first thing a new account does. */
export default function SetupOrg() {
  const router = useRouter();
  const { data: session } = useSession();
  const orgs = useOrgs();
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  const first = session?.user?.name?.trim().split(/\s+/)[0];
  const isFirst = orgs.data?.length === 0;
  const name = typed ?? (isFirst && first ? `${first}'s organization` : "");

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem("");
    try {
      const org = await send<{ slug: string }>("POST", "/org", { name });
      await orgs.mutate();
      router.replace(`/o/${org.slug}`);
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  };

  return (
    <CenterCard>
      <h1 className="text-lg font-semibold tracking-tight text-balance">{isFirst ? "Name your organization" : "New organization"}</h1>
      <p className="mb-5 mt-1 text-sm text-muted-foreground text-pretty">Your monitors, teams and status pages live in it. You can rename it and invite people later.</p>
      <form onSubmit={submit} noValidate>
        <Field label="Name" placeholder="Acme" value={name} maxLength={60} autoFocus autoComplete="organization" onChange={(event) => setTyped(event.target.value)} error={problem || null} />
        <div className="mt-3 flex justify-end gap-2">
          {orgs.data && orgs.data.length > 0 && (
            <Link href="/dashboard" className={button.ghost}>
              Cancel
            </Link>
          )}
          <button type="submit" className={button.primary} disabled={busy || !name.trim()}>
            <BusyLabel busy={busy} working="Creating…">
              Create organization
            </BusyLabel>
          </button>
        </div>
      </form>
    </CenterCard>
  );
}
