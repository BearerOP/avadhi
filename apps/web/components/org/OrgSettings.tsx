"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, LogOut } from "lucide-react";
import { toast } from "sonner";
import { ApiError, api, send } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import { useOrg, useOrgPath, useOrgSlug, useOrgs, type PeopleDto } from "../../lib/org";
import { useApi } from "../../lib/use-data";
import ConfirmDialog from "../dashboard/ConfirmDialog";
import { ActionRow, Group, Rows, SettingsPage } from "../app/Settings";
import { BusyLabel } from "../ui/controls";
import { button, inputClass } from "../ui/styles";
import { SECTIONS, type Section } from "./sections";
import Members from "./Members";
import Teams from "./Teams";
import DeleteOrg from "./DeleteOrg";
import Overview from "./Overview";
import Usage from "./Usage";

const HEADS: Record<Exclude<Section, "overview">, string> = {
  general: "Its name, and leaving or deleting it",
  teams: "A team owns monitors and status pages. Only its people, and the organization's admins, can see them.",
  members: "Everyone here, and those who were invited",
  usage: "What the organization uses, and its limits",
  audit: "Who changed what, and when",
};

export default function OrgSettings({ section }: { section: Section }) {
  const slug = useOrgSlug();
  const path = useOrgPath();
  const people = useApi<PeopleDto>(slug ? `/org/${slug}/people` : null);
  if (section === "overview") return <Overview people={people.data} />;

  const frame = {
    title: SECTIONS.find((entry) => entry.key === section)!.label,
    description: HEADS[section],
    back: { label: "Settings", href: path("/settings/overview"), phoneOnly: true },
  };
  if (section === "audit" || section === "usage") return <SettingsPage {...frame}>{section === "audit" ? <Audit /> : <Usage />}</SettingsPage>;
  if (!people.data) {
    return (
      <SettingsPage {...frame}>
        {people.error ? (
          <div className="py-16 text-center">
            <p className="text-sm">{people.error.message}</p>
            <button type="button" className={`${button.secondary} mt-4`} onClick={() => people.mutate()}>
              Try again
            </button>
          </div>
        ) : (
          <div className="h-56 animate-pulse rounded-xl bg-foreground/[0.05]" aria-hidden="true" />
        )}
      </SettingsPage>
    );
  }
  const onChanged = () => people.mutate();
  if (section === "members") return <Members people={people.data} onChanged={onChanged} frame={frame} />;
  if (section === "teams") return <Teams people={people.data} onChanged={onChanged} frame={frame} />;
  return (
    <SettingsPage {...frame}>
      <General people={people.data} />
    </SettingsPage>
  );
}

function General({ people }: { people: PeopleDto }) {
  const org = useOrg();
  const orgs = useOrgs();
  const router = useRouter();
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  if (!org) return null;
  const name = typed ?? org.name;

  return (
    <>
      <Group title="Name">
        <form
          noValidate
          className="rounded-xl border border-border bg-surface p-4"
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            setProblem("");
            try {
              await send("PATCH", `/org/${org.slug}`, { name });
              await orgs.mutate();
              setTyped(null);
              toast.success("Organization renamed");
            } catch (error) {
              setProblem(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="flex flex-wrap items-center gap-3">
            <input
              aria-label="Name of the organization"
              aria-describedby="org-name-note"
              aria-invalid={Boolean(problem)}
              value={name}
              maxLength={60}
              disabled={!org.canManage}
              autoComplete="off"
              onChange={(event) => setTyped(event.target.value)}
              className={`${inputClass} min-w-0 flex-1 basis-48 disabled:opacity-60`}
            />
            {org.canManage && (
              <button type="submit" className={button.primary} disabled={busy || !name.trim() || name.trim() === org.name}>
                <BusyLabel busy={busy} working="Saving…">
                  Save
                </BusyLabel>
              </button>
            )}
          </div>
          <p id="org-name-note" className={`mt-2 min-h-4 text-xs ${problem ? "text-red-600 dark:text-red-400" : "text-muted-foreground"}`}>
            {problem || (org.canManage ? "Shown in invitations and to everyone in the organization." : "Only an owner or admin can change this.")}
          </p>
        </form>
      </Group>

      {org.canManage && (
        <Group title="Data">
          <Rows>
            <ActionRow icon={Download} title="Export" description="One JSON file with the teams, monitors, 90 days of history, incidents and status pages. Passwords and channel addresses are left out.">
              <button
                type="button"
                className={button.secondary}
                disabled={exporting}
                onClick={async () => {
                  setExporting(true);
                  try {
                    const file = await api<object>(`/org/${org.slug}/export`);
                    const url = URL.createObjectURL(new Blob([JSON.stringify(file, null, 2)], { type: "application/json" }));
                    const link = document.createElement("a");
                    link.href = url;
                    link.download = `${org.slug}-${new Date().toISOString().slice(0, 10)}.json`;
                    link.click();
                    setTimeout(() => URL.revokeObjectURL(url), 10_000);
                  } catch (error) {
                    toast.error(error instanceof Error ? error.message : "Something went wrong. Try again.");
                  } finally {
                    setExporting(false);
                  }
                }}
              >
                <BusyLabel busy={exporting} working="Preparing…">
                  Download
                </BusyLabel>
              </button>
            </ActionRow>
          </Rows>
        </Group>
      )}

      <Group title="Danger zone">
        <Rows>
          <ActionRow icon={LogOut} title="Leave" description="You lose access to its monitors and stop being alerted. What you added stays with its team.">
            <button type="button" className={button.secondary} onClick={() => setLeaving(true)}>
              Leave
            </button>
          </ActionRow>
          {people.canOwn && <DeleteOrg slug={org.slug} name={org.name} />}
        </Rows>
      </Group>
      <ConfirmDialog
        open={leaving}
        onClose={() => setLeaving(false)}
        title={`Leave ${org.name}?`}
        body="Someone has to invite you before you can come back."
        action="Leave"
        onConfirm={async () => {
          await send("DELETE", `/org/${org.slug}/members/${people.me}`);
          await orgs.mutate();
          router.replace("/dashboard");
        }}
      />
    </>
  );
}

interface Entry {
  id: string;
  actor: string;
  action: string;
  target: string;
  createdAt: string;
}

const WORDS: Record<string, string> = {
  "organization.created": "created the organization",
  "organization.renamed": "renamed the organization",
  "organization.exported": "exported the organization",
  "member.role": "changed a role",
  "member.removed": "removed a member",
  "member.left": "left the organization",
  "team.created": "created a team",
  "team.renamed": "renamed a team",
  "team.deleted": "deleted a team",
  "team.member": "changed a team",
  "team.member-removed": "removed someone from a team",
  "invitation.sent": "invited",
  "invitation.resent": "sent an invitation again",
  "invitation.revoked": "withdrew an invitation",
  "invitation.accepted": "accepted an invitation",
  "alerts.changed": "changed who is alerted",
  "channel.added": "added a channel",
  "channel.removed": "removed a channel",
};

function Audit() {
  const slug = useOrgSlug();
  const path = `/org/${slug}/audit`;
  const { data, error } = useApi<Entry[]>(path);
  const [more, setMore] = useState<Entry[]>([]);
  const [ended, setEnded] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!data) return <p className="text-sm text-muted-foreground">{error?.message ?? "Loading…"}</p>;
  const entries = [...data, ...more];

  return (
    <>
      <ul className="divide-y divide-border rounded-xl border border-border bg-surface">
        {entries.length === 0 && <li className="px-5 py-10 text-center text-sm text-muted-foreground">Nothing has been changed yet.</li>}
        {entries.map((entry) => (
          <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 px-4 py-3 text-sm">
            <p className="min-w-0 [overflow-wrap:anywhere]">
              <span className="font-medium">{entry.actor}</span> <span className="text-muted-foreground">{WORDS[entry.action] ?? entry.action}</span>
              {entry.target && <span>{` · ${entry.target}`}</span>}
            </p>
            <time dateTime={entry.createdAt} className="text-xs tabular-nums text-muted-foreground">
              {formatDateTime(entry.createdAt)}
            </time>
          </li>
        ))}
      </ul>
      {!ended && entries.length >= 50 && (
        <button
          type="button"
          className={`${button.ghost} mt-3`}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const next = await api<Entry[]>(`${path}?before=${encodeURIComponent(entries.at(-1)!.createdAt)}`);
              setMore((list) => [...list, ...next]);
              if (next.length < 50) setEnded(true);
            } catch {
              toast.error("The older entries could not be loaded.");
            } finally {
              setBusy(false);
            }
          }}
        >
          Show older
        </button>
      )}
    </>
  );
}

