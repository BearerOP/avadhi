"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useSWRConfig } from "swr";
import { Pencil, Plus, Trash2, UsersRound, X } from "lucide-react";
import { toast } from "sonner";
import { ApiError, send } from "../../lib/api";
import { TEAM_ROLES, teamRoleName, useOrgPath, useOrgSlug, useOrgs, type PeopleDto, type TeamRole } from "../../lib/org";
import { useApi } from "../../lib/use-data";
import { ActionRow, Group, LinkRow, Rows, SettingsPage, type Frame } from "../app/Settings";
import ConfirmDialog from "../dashboard/ConfirmDialog";
import Avatar from "../ui/Avatar";
import Dialog from "../ui/Dialog";
import Menu from "../ui/Menu";
import { BusyLabel, Field } from "../ui/controls";
import { Select } from "../ui/Select";
import { button, small } from "../ui/styles";
import EmptyState from "../app/EmptyState";
import Alerts from "./Alerts";
import { failed } from "./Members";

type Team = PeopleDto["teams"][number];

const owned = (team: Team) => `${count(team.projects, "project")} · ${count(team.statusPages, "status page")}`;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Every team this person sees, each leading to its own page. */
export default function Teams({ people, onChanged, frame }: { people: PeopleDto; onChanged: () => Promise<unknown>; frame: Frame }) {
  const path = useOrgPath();
  const orgs = useOrgs();
  const [adding, setAdding] = useState(false);

  return (
    <SettingsPage
      {...frame}
      actions={
        people.canManage && (
          <button type="button" className={button.primary} onClick={() => setAdding(true)}>
            <Plus />
            New team
          </button>
        )
      }
    >
      {people.teams.length === 0 ? (
        <EmptyState inColumn drawing="team" title="You are not in a team yet">
          Teams own the monitors and hear about their outages. Ask an admin to add you to one.
        </EmptyState>
      ) : (
        <Rows>
          {people.teams.map((team) => (
            <LinkRow key={team.id} href={path(`/settings/teams/${team.id}`)} icon={UsersRound} title={team.name} description={owned(team)} value={count(team.members.length, "member")} />
          ))}
        </Rows>
      )}
      <Dialog open={adding} onClose={() => setAdding(false)} title="New team">
        <NameForm team={null} onClose={() => setAdding(false)} onSaved={() => Promise.all([onChanged(), orgs.mutate()])} />
      </Dialog>
    </SettingsPage>
  );
}

/** One team: its people, how it is alerted, and its name. */
export function TeamPage({ id }: { id: string }) {
  const slug = useOrgSlug();
  const path = useOrgPath();
  const router = useRouter();
  const orgs = useOrgs();
  const known = orgs.data?.find((org) => org.slug === slug)?.teams.find((team) => team.id === id);
  const { data: people, error, mutate } = useApi<PeopleDto>(slug ? `/org/${slug}/people` : null);
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const team = people?.teams.find((entry) => entry.id === id);
  const { mutate: mutateAll } = useSWRConfig();
  // The alert levels below name the team's people too.
  const refresh = () => Promise.all([mutate(), orgs.mutate(), mutateAll((key) => Array.isArray(key) && key[0] === `/team/${id}/alerts`)]);
  const back = { label: "Teams", href: path("/settings/teams") };

  if (!people || !team) {
    return (
      <SettingsPage title={known?.name ?? "Team"} back={back}>
        {people || error ? (
          <EmptyState inColumn drawing={people ? "team" : "missing"} title={people ? "This team does not exist" : "The team could not be loaded"}>
            {people ? "It may have been deleted, or you are not in it." : error?.message}
          </EmptyState>
        ) : (
          <div className="h-56 animate-pulse rounded-xl bg-foreground/[0.05]" aria-hidden="true" />
        )}
      </SettingsPage>
    );
  }
  const mayDelete = people.canManage && people.teams.length > 1;

  return (
    <SettingsPage title={team.name} description={owned(team)} back={back}>
      <People team={team} people={people} onChanged={refresh} />
      <Alerts teamId={team.id} />
      {team.canManage && (
        <Group title="Manage">
          <Rows>
            <ActionRow icon={Pencil} title="Name" description={team.name}>
              <button type="button" className={button.secondary} onClick={() => setRenaming(true)}>
                Rename
              </button>
            </ActionRow>
            {mayDelete && (
              <ActionRow icon={Trash2} title="Delete" description="Its monitors and status pages have to be moved or deleted first.">
                <button type="button" className={button.secondary} onClick={() => setDeleting(true)}>
                  Delete team
                </button>
              </ActionRow>
            )}
          </Rows>
        </Group>
      )}

      <Dialog open={renaming} onClose={() => setRenaming(false)} title="Rename team">
        <NameForm team={team} onClose={() => setRenaming(false)} onSaved={refresh} />
      </Dialog>
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title={`Delete ${team.name}?`}
        body={team.projects + team.statusPages > 0 ? `It still owns ${count(team.projects, "project")} and ${count(team.statusPages, "status page")}. Move or delete them first.` : "Its people stay in the organization."}
        action="Delete team"
        onConfirm={async () => {
          await send("DELETE", `/org/${slug}/teams/${team.id}`);
          toast.success("Team deleted");
          router.replace(path("/settings/teams"));
          await refresh();
        }}
      />
    </SettingsPage>
  );
}

function People({ team, people, onChanged }: { team: Team; people: PeopleDto; onChanged: () => Promise<unknown> }) {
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
    <Group
      title="Members"
      aside={
        team.canManage && outside.length > 0 && (
          <Menu
            label={`Add someone to ${team.name}`}
            align="end"
            className={`${button.secondary} ${small}`}
            items={outside.map((member) => ({ key: member.id, label: member.name || member.email, onSelect: () => void run(member.id, () => send("PUT", `${base}/${member.id}`, { role: "RESPONDER" })) }))}
          >
            <Plus />
            Add member
          </Menu>
        )
      }
    >
      <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
        {team.members.length === 0 && <li className="px-4 py-5 text-sm text-muted-foreground">Nobody yet. Alerts go to the organization&apos;s owners until someone is added.</li>}
        {team.members.map(({ id, role }) => {
          const member = byId.get(id);
          if (!member) return null;
          const label = member.name || member.email;
          return (
            <li key={id} className="flex items-center gap-3 py-2.5 pl-4 pr-2">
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
    </Group>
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
