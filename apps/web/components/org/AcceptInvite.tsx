"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { signOut, useSession } from "next-auth/react";
import { ApiError, api, send } from "../../lib/api";
import { clearSavedData } from "../../lib/data-cache";
import { orgRoleName, teamRoleName, useOrgs, type OrgRole, type TeamRole } from "../../lib/org";
import { useSignIn } from "../../providers/sign-in";
import { BusyLabel } from "../ui/controls";
import { button } from "../ui/styles";
import CenterCard from "./CenterCard";

interface Invite {
  organization: string;
  team: string | null;
  invitedBy: string | null;
  email: string;
  orgRole: OrgRole;
  teamRole: TeamRole;
}

export default function AcceptInvite({ token }: { token: string }) {
  const path = `/invite/${encodeURIComponent(token)}`;
  const { data: session, status } = useSession();
  const { openSignIn } = useSignIn();
  const orgs = useOrgs();
  const router = useRouter();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Invite>(path).then(setInvite, (error) => setProblem(error instanceof ApiError ? error.message : "This could not be loaded."));
  }, [path]);

  if (!invite) {
    return (
      <CenterCard>
        <h1 className="text-lg font-semibold tracking-tight">{problem ? "This invitation cannot be used" : "Invitation"}</h1>
        <p className="mt-1 min-h-5 text-sm text-muted-foreground text-pretty">{problem || "Loading…"}</p>
      </CenterCard>
    );
  }

  const mine = session?.user?.email?.toLowerCase() === invite.email;
  const role = [
    invite.orgRole === "MEMBER" ? null : `an ${orgRoleName(invite.orgRole).toLowerCase()} of the organization`,
    invite.team ? `a ${teamRoleName(invite.teamRole).toLowerCase()} in the ${invite.team} team` : null,
  ].filter(Boolean);

  const accept = async () => {
    setBusy(true);
    setProblem("");
    try {
      const { org } = await send<{ org: string }>("POST", `${path}/accept`);
      await orgs.mutate();
      router.replace(`/o/${org}`);
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
      setBusy(false);
    }
  };

  return (
    <CenterCard>
      <p className="text-sm text-muted-foreground">{invite.invitedBy ? `${invite.invitedBy} invited you` : "You are invited"}</p>
      <h1 className="mt-1 text-xl font-semibold tracking-tight text-balance [overflow-wrap:anywhere]">Join {invite.organization}</h1>
      <p className="mt-1 text-sm text-muted-foreground text-pretty">{role.length ? `You will be ${role.join(" and ")}.` : "You will be a member of the organization."}</p>

      <div className="mt-6">
        {status === "authenticated" && mine ? (
          <button type="button" className={`${button.primary} h-10 w-full`} disabled={busy} onClick={accept}>
            <BusyLabel busy={busy} working="Joining…">
              Accept invitation
            </BusyLabel>
          </button>
        ) : status === "authenticated" ? (
          <>
            <p className="mb-3 text-sm text-pretty [overflow-wrap:anywhere]">
              This invitation is for <span className="font-medium">{invite.email}</span>. You are signed in as {session?.user?.email}.
            </p>
            <button
              type="button"
              className={`${button.secondary} h-10 w-full`}
              onClick={() => {
                clearSavedData();
                void signOut({ callbackUrl: window.location.href });
              }}
            >
              Sign out and use the other account
            </button>
          </>
        ) : (
          <>
            <button type="button" className={`${button.primary} h-10 w-full`} disabled={status === "loading"} onClick={() => openSignIn(window.location.pathname)}>
              Sign in to accept
            </button>
            <p className="mt-3 text-center text-xs text-muted-foreground [overflow-wrap:anywhere]">Use the account with {invite.email}.</p>
          </>
        )}
      </div>
      <p role="alert" className="text-sm text-red-600 not-empty:mt-3 dark:text-red-400">
        {problem}
      </p>
    </CenterCard>
  );
}
