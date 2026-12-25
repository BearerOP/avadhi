"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Download } from "lucide-react";
import { motion } from "framer-motion";
import { toast } from "sonner";
import { ApiError, api, send } from "../../lib/api";
import { formatDateTime } from "../../lib/format";
import { useOrg, useOrgPath, useOrgSlug, useOrgs, type PeopleDto } from "../../lib/org";
import { useApi } from "../../lib/use-data";
import ConfirmDialog from "../dashboard/ConfirmDialog";
import { BusyLabel, Field } from "../ui/controls";
import { button } from "../ui/styles";
import { SECTIONS, type Section } from "./sections";
import Alerts from "./Alerts";
import Members from "./Members";
import Teams from "./Teams";
import DeleteOrg from "./DeleteOrg";
import Usage from "./Usage";

export default function OrgSettings({ section }: { section: Section }) {
  const org = useOrg();
  const slug = useOrgSlug();
  const path = useOrgPath();
  const people = useApi<PeopleDto>(slug ? `/org/${slug}/people` : null);
  const sections = SECTIONS.filter((entry) => entry.key !== "audit" || org?.canManage);

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-20 pt-8 sm:px-6 sm:pt-10">
      <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
      <p className="mt-1 min-h-5 truncate text-sm text-muted-foreground">{org ? `${org.name} · you are ${org.role === "MEMBER" ? "a member" : org.role === "ADMIN" ? "an admin" : "an owner"}` : ""}</p>

      <nav aria-label="Settings" className="-mx-4 mt-6 overflow-x-auto border-b border-border px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
        <ul className="flex gap-1">
          {sections.map((entry) => (
            <li key={entry.key}>
              <Link
                href={path(`/settings/${entry.key}`)}
                aria-current={entry.key === section ? "page" : undefined}
                className="relative flex h-10 items-center whitespace-nowrap rounded-lg px-3 text-sm text-muted-foreground outline-none transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand/50 aria-[current=page]:font-medium aria-[current=page]:text-foreground"
              >
                {entry.label}
                {entry.key === section && <motion.span layoutId="settings-tab" transition={{ type: "spring", duration: 0.3, bounce: 0 }} className="absolute inset-x-3 -bottom-px h-0.5 rounded-full bg-brand" />}
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <div className="mt-8">
        {section === "audit" ? (
          <Audit />
        ) : section === "alerts" ? (
          <Alerts />
        ) : people.data ? (
          section === "members" ? (
            <Members people={people.data} onChanged={() => people.mutate()} />
          ) : section === "teams" ? (
            <Teams people={people.data} onChanged={() => people.mutate()} />
          ) : (
            <General people={people.data} />
          )
        ) : people.error ? (
          <div className="py-16 text-center">
            <p className="text-sm">{people.error.message}</p>
            <button type="button" className={`${button.secondary} mt-4`} onClick={() => people.mutate()}>
              Try again
            </button>
          </div>
        ) : (
          <div className="animate-pulse space-y-3" aria-hidden="true">
            <div className="h-9 w-40 rounded-xl bg-foreground/[0.07]" />
            <div className="h-56 rounded-2xl bg-foreground/[0.05]" />
          </div>
        )}
      </div>
    </main>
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
    <div className="max-w-md">
      <form
        noValidate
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
        <Field label="Name" value={name} maxLength={60} disabled={!org.canManage} autoComplete="off" onChange={(event) => setTyped(event.target.value)} error={problem || null} hint={org.canManage ? "Shown in invitations and to everyone in the organization." : "Only an owner or admin can change this."} />
        {org.canManage && (
          <button type="submit" className={`${button.primary} mt-3`} disabled={busy || !name.trim() || name.trim() === org.name}>
            <BusyLabel busy={busy} working="Saving…">
              Save
            </BusyLabel>
          </button>
        )}
      </form>

      <Usage />

      {org.canManage && (
        <section className="mt-10 border-t border-border pt-6">
          <h2 className="text-sm font-medium">Export</h2>
          <p className="mt-1 text-sm text-muted-foreground text-pretty">One JSON file with the teams, monitors, 90 days of history, incidents and status pages. Passwords and channel addresses are left out.</p>
          <button
            type="button"
            className={`${button.secondary} mt-3`}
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
            <Download />
            <BusyLabel busy={exporting} working="Preparing…">
              Download
            </BusyLabel>
          </button>
        </section>
      )}

      <section className="mt-10 border-t border-border pt-6">
        <h2 className="text-sm font-medium">Leave {org.name}</h2>
        <p className="mt-1 text-sm text-muted-foreground text-pretty">You lose access to its monitors and stop being alerted. What you added stays with its team.</p>
        <button type="button" className={`${button.secondary} mt-3`} onClick={() => setLeaving(true)}>
          Leave organization
        </button>
      </section>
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
      {people.canOwn && <DeleteOrg slug={org.slug} name={org.name} />}
    </div>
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
      <ul className="divide-y divide-border rounded-2xl border border-border bg-surface">
        {entries.length === 0 && <li className="px-5 py-10 text-center text-sm text-muted-foreground">Nothing has been changed yet.</li>}
        {entries.map((entry) => (
          <li key={entry.id} className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-0.5 px-4 py-3 text-sm sm:px-5">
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

