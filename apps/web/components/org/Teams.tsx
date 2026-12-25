"use client";

import { useState } from "react";
import { MoreHorizontal, Pencil, Plus, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { ApiError, send } from "../../lib/api";
import { TEAM_ROLES, teamRoleName, useOrgSlug, useOrgs, type PeopleDto, type TeamRole } from "../../lib/org";
import ConfirmDialog from "../dashboard/ConfirmDialog";
import Avatar from "../ui/Avatar";
import Dialog from "../ui/Dialog";
import Menu from "../ui/Menu";
import { BusyLabel, Field } from "../ui/controls";
import { Select } from "../ui/Select";
import { button } from "../ui/styles";
import { failed } from "./Members";

type Team = PeopleDto["teams"][number];

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default function Teams({ people, onChanged }: { people: PeopleDto; onChanged: () => Promise<unknown> }) {
  const slug = useOrgSlug();
  const orgs = useOrgs();
  // "new", or the team being renamed.
  const [naming, setNaming] = useState<"new" | Team | null>(null);
  const [deleting, setDeleting] = useState<Team | null>(null);
  const refresh = () => Promise.all([onChanged(), orgs.mutate()]);

  return (
    <>
      <div className="mb-4 flex min-h-9 flex-wrap items-center justify-between gap-3">
        <h2 className="text-base font-semibold">
          Teams <span className="ml-1 text-sm font-normal tabular-nums text-muted-foreground">{people.teams.length}</span>
        </h2>
        {people.canManage && (
          <button type="button" className={button.primary} onClick={() => setNaming("new")}>
            <Plus />
            New team
          </button>
        )}
      </div>
      <p className="-mt-2 mb-5 max-w-prose text-sm text-muted-foreground text-pretty">A team owns monitors and status pages. Only its people, and the organization&apos;s admins, can see them.</p>

      {people.teams.length === 0 && <p className="rounded-2xl border border-dashed border-border px-5 py-12 text-center text-sm text-muted-foreground">You are not in a team yet. Ask an admin to add you to one.</p>}
      <div className="space-y-5">
        {people.teams.map((team) => (
          <TeamCard key={team.id} team={team} people={people} onChanged={refresh} onRename={() => setNaming(team)} onDelete={() => setDeleting(team)} />
        ))}
      </div>

      <Dialog open={naming !== null} onClose={() => setNaming(null)} title={naming === "new" ? "New team" : "Rename team"}>
        {naming !== null && <NameForm key={naming === "new" ? "new" : naming.id} team={naming === "new" ? null : naming} onClose={() => setNaming(null)} onSaved={refresh} />}
      </Dialog>
      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={`Delete ${deleting?.name ?? "team"}?`}
        body={
          deleting && deleting.projects + deleting.statusPages > 0
            ? `It still owns ${count(deleting.projects, "project")} and ${count(deleting.statusPages, "status page")}. Move or delete them first.`
            : "Its people stay in the organization."
        }
        action="Delete team"
        onConfirm={async () => {
          if (!deleting) return;
          await send("DELETE", `/org/${slug}/teams/${deleting.id}`);
          await refresh();
          toast.success("Team deleted");
        }}
      />
    </>
  );
}

function TeamCard({ team, people, onChanged, onRename, onDelete }: { team: Team; people: PeopleDto; onChanged: () => Promise<unknown>; onRename: () => void; onDelete: () => void }) {
  const slug = useOrgSlug();
  const [pending, setPending] = useState<string | null>(null);
  const byId = new Map(people.members.map((member) => [member.id, member]));
  const outside = people.members.filter((member) => !team.members.some((entry) => entry.id === member.id));
  const base = `/org/${slug}/teams/${team.id}/members`;

  const run = async (userId: string, work: () => Promise<unknown>) => {
    setPending(userId);
    try {
      await work();
      await onChanged();
    } catch (error) {
      failed(error);
    } finally {
      setPending(null);
    }
  };

  return (
    <section className="rounded-2xl border border-border bg-surface" aria-label={team.name}>
      <div className="flex min-h-14 items-center gap-3 border-b border-border py-2 pl-4 pr-2 sm:pl-5 sm:pr-3">
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-sm font-semibold" title={team.name}>
            {team.name}
          </h3>
          <p className="text-xs text-muted-foreground">
            {count(team.projects, "project")} · {count(team.statusPages, "status page")}
          </p>
        </div>
        {team.canManage && (
          <Menu
            label={`More for ${team.name}`}
            align="end"
            className="grid size-9 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 [&_svg]:size-4"
            items={[
              { label: "Rename", icon: <Pencil />, onSelect: onRename },
              ...(people.canManage && people.teams.length > 1 ? [{ label: "Delete team", icon: <Trash2 />, danger: true, onSelect: onDelete }] : []),
            ]}
          >
            <MoreHorizontal />
          </Menu>
        )}
      </div>
      <ul className="divide-y divide-border">
        {team.members.length === 0 && <li className="px-4 py-5 text-sm text-muted-foreground sm:px-5">Nobody yet. Alerts go to the organization&apos;s owners until someone is added.</li>}
        {team.members.map(({ id, role }) => {
          const member = byId.get(id);
          if (!member) return null;
          const label = member.name || member.email;
          return (
            <li key={id} className="flex items-center gap-3 py-2.5 pl-4 pr-2 sm:pl-5 sm:pr-3">
              <Avatar name={member.name} email={member.email} image={member.image} className="size-8 text-[11px]" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" title={label}>
                  {label}
                </p>
                <p className="truncate text-xs text-muted-foreground" title={member.email}>
                  {member.email}
                </p>
              </div>
              {team.canManage ? (
                <Select
                  aria-label={`Role of ${label} in ${team.name}`}
                  value={role}
                  disabled={pending === id}
                  options={TEAM_ROLES}
                  onChange={(next: TeamRole) => next !== role && void run(id, () => send("PUT", `${base}/${id}`, { role: next }))}
                  className="!h-9 !w-32 shrink-0"
                />
              ) : (
                <span className="shrink-0 pr-2 text-sm text-muted-foreground">{teamRoleName(role)}</span>
              )}
              {(team.canManage || id === people.me) && (
                <button
                  type="button"
                  aria-label={id === people.me ? `Leave ${team.name}` : `Remove ${label} from ${team.name}`}
                  title={id === people.me ? "Leave the team" : "Remove from the team"}
                  disabled={pending === id}
                  onClick={() => run(id, () => send("DELETE", `${base}/${id}`))}
                  className="grid size-9 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 disabled:opacity-40"
                >
                  <X className="size-4" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {team.canManage && outside.length > 0 && (
        <div className="border-t border-border p-2 sm:px-3">
          <Menu
            label={`Add someone to ${team.name}`}
            className={`${button.ghost} h-9 px-3`}
            items={outside.map((member) => ({ label: member.name || member.email, onSelect: () => void run(member.id, () => send("PUT", `${base}/${member.id}`, { role: "RESPONDER" })) }))}
          >
            <Plus />
            Add a member
          </Menu>
        </div>
      )}
    </section>
  );
}

function NameForm({ team, onClose, onSaved }: { team: Team | null; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const slug = useOrgSlug();
  const [name, setName] = useState(team?.name ?? "");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setProblem("");
        try {
          if (team) await send("PATCH", `/org/${slug}/teams/${team.id}`, { name });
          else await send("POST", `/org/${slug}/teams`, { name });
          await onSaved();
          toast.success(team ? "Team renamed" : "Team created");
          onClose();
        } catch (error) {
          setProblem(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
          setBusy(false);
        }
      }}
    >
      <Field label="Name" placeholder="Platform" value={name} maxLength={40} autoFocus autoComplete="off" onChange={(event) => setName(event.target.value)} error={problem || null} />
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" className={button.ghost} onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className={button.primary} disabled={busy || !name.trim()}>
          <BusyLabel busy={busy} working="Saving…">
            {team ? "Save" : "Create team"}
          </BusyLabel>
        </button>
      </div>
    </form>
  );
}
