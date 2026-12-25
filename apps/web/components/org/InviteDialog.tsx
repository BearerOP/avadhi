"use client";

import { useState } from "react";
import { toast } from "sonner";
import { ApiError, send } from "../../lib/api";
import { ORG_ROLES, TEAM_ROLES, useOrgSlug, type OrgRole, type PeopleDto, type TeamRole } from "../../lib/org";
import Dialog from "../ui/Dialog";
import { BusyLabel, Field } from "../ui/controls";
import { Select } from "../ui/Select";
import { button } from "../ui/styles";

interface Props {
  open: boolean;
  people: PeopleDto;
  /** The team chosen to begin with. */
  teamId?: string;
  onClose: () => void;
  onSent: () => Promise<unknown>;
}

export default function InviteDialog(props: Props) {
  return (
    <Dialog open={props.open} onClose={props.onClose} title="Invite someone" description="They get an email with a link and join by signing in with that address.">
      <Form {...props} />
    </Dialog>
  );
}

function Form({ people, teamId, onClose, onSent }: Props) {
  const slug = useOrgSlug();
  const teams = people.teams.filter((team) => team.canManage);
  const [email, setEmail] = useState("");
  const [team, setTeam] = useState(teamId ?? teams[0]?.id ?? "");
  const [teamRole, setTeamRole] = useState<TeamRole>("RESPONDER");
  const [orgRole, setOrgRole] = useState<OrgRole>("MEMBER");
  const [problem, setProblem] = useState<{ field?: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <form
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setProblem(null);
        try {
          const { mailed } = await send<{ mailed: boolean }>("POST", `/org/${slug}/invitations`, { email, teamId: team || null, teamRole, orgRole });
          if (mailed) toast.success(`Invitation sent to ${email.trim()}`);
          else toast.error("The invitation is saved, but its email could not be sent. Try sending it again in a minute.");
          await onSent();
          onClose();
        } catch (error) {
          setProblem(error instanceof ApiError ? { field: error.field, message: error.message } : { message: "Something went wrong. Try again." });
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field
        label="Email"
        type="email"
        placeholder="name@example.com"
        value={email}
        autoFocus
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        onChange={(event) => setEmail(event.target.value)}
        error={problem?.field === "email" ? problem.message : null}
      />
      <div className="mt-2 grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <label htmlFor="invite-team" className="mb-1.5 block text-sm font-medium">
            Team
          </label>
          <Select id="invite-team" value={team} onChange={setTeam} options={teams.map((entry) => ({ value: entry.id, label: entry.name }))} />
        </div>
        <div className="min-w-0">
          <label htmlFor="invite-team-role" className="mb-1.5 block text-sm font-medium">
            Role in the team
          </label>
          <Select id="invite-team-role" value={teamRole} onChange={setTeamRole} options={TEAM_ROLES} />
        </div>
      </div>
      {people.canManage && (
        <div className="mt-4">
          <label htmlFor="invite-org-role" className="mb-1.5 block text-sm font-medium">
            Role in the organization
          </label>
          <Select id="invite-org-role" value={orgRole} onChange={setOrgRole} options={ORG_ROLES.filter((role) => role.value !== "OWNER" || people.canOwn)} />
        </div>
      )}
      <p role="alert" className="mt-2 min-h-5 text-sm text-red-600 dark:text-red-400">
        {problem && problem.field !== "email" ? problem.message : ""}
      </p>
      <div className="mt-2 flex justify-end gap-2">
        <button type="button" className={button.ghost} onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className={button.primary} disabled={busy || !email.trim()}>
          <BusyLabel busy={busy} working="Sending…">
            Send invitation
          </BusyLabel>
        </button>
      </div>
    </form>
  );
}
