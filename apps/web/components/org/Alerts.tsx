"use client";

import { useState } from "react";
import { BellRing, Plus, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ApiError, send } from "../../lib/api";
import { KIND_NAME, type ChannelDto, type ChannelKind, type TeamAlerts } from "../../lib/alerts";
import { useOrg } from "../../lib/org";
import { useApi } from "../../lib/use-data";
import PolicyForm, { LevelList } from "../alerts/PolicyForm";
import TestAlert from "../alerts/TestAlert";
import ConfirmDialog from "../dashboard/ConfirmDialog";
import Dialog from "../ui/Dialog";
import { BusyLabel, CopyButton, Field } from "../ui/controls";
import { Select } from "../ui/Select";
import { button } from "../ui/styles";
import { MailWarning } from "./Usage";

/** How a team is alerted: its levels, and channels besides email. */
export default function Alerts() {
  const org = useOrg();
  const [chosen, setChosen] = useState<string | null>(null);
  const team = org?.teams.find((entry) => entry.id === chosen) ?? org?.teams[0];
  const { data, error, mutate } = useApi<TeamAlerts>(team ? `/team/${team.id}/alerts` : null, { revalidateOnFocus: false });
  const [testing, setTesting] = useState(false);

  if (org && org.teams.length === 0) return <p className="rounded-2xl border border-dashed border-border px-5 py-12 text-center text-sm text-muted-foreground">You are not in a team yet. Ask an admin to add you to one.</p>;

  return (
    <div className="max-w-2xl">
      {org && org.teams.length > 1 && team && (
        <div className="mb-6 flex items-center gap-3">
          <span className="text-sm text-muted-foreground">Team</span>
          <Select aria-label="Team" value={team.id} onChange={setChosen} className="!h-9 !w-56" options={org.teams.map((entry) => ({ value: entry.id, label: entry.name }))} />
        </div>
      )}
      {!data || data.team.id !== team?.id ? (
        error ? (
          <p className="text-sm text-muted-foreground">{error.message}</p>
        ) : (
          <div className="h-72 animate-pulse rounded-2xl bg-foreground/[0.05]" aria-hidden="true" />
        )
      ) : (
        <>
          <MailWarning />
          <section className="rounded-2xl border border-border bg-surface p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 flex-1 basis-64">
                <h2 className="text-base font-semibold">Who is told</h2>
                <p className="mt-1 text-sm text-muted-foreground text-pretty">
                  {`Used by every project of ${data.team.name} that has no levels of its own. Each next level is told if nobody has acknowledged by then.`}
                </p>
              </div>
              {data.canEdit && data.monitor && (
                <button type="button" className={button.secondary} onClick={() => setTesting(true)}>
                  <BellRing />
                  Test
                </button>
              )}
            </div>
            {data.canEdit ? (
              <PolicyForm
                key={`${data.team.id}:${JSON.stringify(data.policy)}`}
                policy={data.policy}
                choices={data}
                onlyChanges
                onSave={async (policy) => {
                  await send("PUT", `/team/${data.team.id}/alerts`, policy);
                  await mutate();
                  toast.success("Alerts saved");
                }}
              />
            ) : (
              <LevelList levels={data.levels} />
            )}
          </section>
          <Channels alerts={data} onChanged={() => mutate()} />
          {data.monitor && <TestAlert open={testing} onClose={() => setTesting(false)} monitor={data.monitor} levels={data.levels} />}
        </>
      )}
    </div>
  );
}

function Channels({ alerts, onChanged }: { alerts: TeamAlerts; onChanged: () => Promise<unknown> }) {
  const base = `/team/${alerts.team.id}/channels`;
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<ChannelDto | null>(null);
  const [testing, setTesting] = useState<string | null>(null);

  const test = async (channel: ChannelDto) => {
    setTesting(channel.id);
    try {
      const { problem } = await send<{ problem: string | null }>("POST", `${base}/${channel.id}/test`);
      if (problem) toast.error(`${channel.name}: ${problem}`);
      else toast.success(`Sent to ${channel.name}`);
      await onChanged();
    } catch (error) {
      toast.error(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
    } finally {
      setTesting(null);
    }
  };

  return (
    <section className="mt-6 rounded-2xl border border-border bg-surface">
      <div className="flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
        <div className="min-w-0 flex-1 basis-64">
          <h2 className="text-base font-semibold">Channels</h2>
          <p className="mt-1 text-sm text-muted-foreground text-pretty">Slack, Discord or your own server. Add one, then choose it in a level above.</p>
        </div>
        {alerts.canEdit && (
          <button type="button" className={button.secondary} disabled={!alerts.canAddChannels} onClick={() => setAdding(true)}>
            <Plus />
            Add channel
          </button>
        )}
      </div>
      {!alerts.canAddChannels && alerts.canEdit && <p className="border-t border-border px-4 py-4 text-sm text-muted-foreground sm:px-5">Channels cannot be added yet: the server has no key to store their addresses with.</p>}
      {alerts.channels.length > 0 && (
        <ul className="divide-y divide-border border-t border-border">
          {alerts.channels.map((channel) => (
            <li key={channel.id} className="flex items-center gap-2 py-2.5 pl-4 pr-2 sm:pl-5 sm:pr-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" title={channel.name}>
                  {channel.name}
                </p>
                <p className={`truncate text-xs ${channel.problem ? "text-red-600 dark:text-red-400" : "text-muted-foreground"}`} title={channel.problem ?? undefined}>
                  {KIND_NAME[channel.kind]}
                  {channel.problem ? ` · ${channel.problem}` : ""}
                </p>
              </div>
              {alerts.canEdit && (
                <>
                  <RowButton label={`Send a message to ${channel.name}`} disabled={testing !== null} onClick={() => test(channel)}>
                    <Send className={testing === channel.id ? "animate-pulse" : ""} />
                  </RowButton>
                  <RowButton label={`Remove ${channel.name}`} onClick={() => setRemoving(channel)}>
                    <Trash2 />
                  </RowButton>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={adding} onClose={() => setAdding(false)} title="Add a channel">
        <AddChannel base={base} onClose={() => setAdding(false)} onAdded={onChanged} />
      </Dialog>
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={`Remove ${removing?.name ?? "channel"}?`}
        body="It is taken out of every level that names it."
        action="Remove channel"
        onConfirm={async () => {
          if (!removing) return;
          await send("DELETE", `${base}/${removing.id}`);
          await onChanged();
          toast.success("Channel removed");
        }}
      />
    </section>
  );
}

function RowButton({ label, children, ...props }: { label: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className="grid size-10 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-[background-color,color,scale] duration-150 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 active:scale-[0.96] disabled:opacity-40 [&_svg]:size-4"
      {...props}
    >
      {children}
    </button>
  );
}

const KINDS: { value: ChannelKind; label: string; placeholder: string; hint: string }[] = [
  { value: "SLACK", label: "Slack", placeholder: "https://hooks.slack.com/services/…", hint: "In Slack: create an app, turn on incoming webhooks, and add one to a channel." },
  { value: "DISCORD", label: "Discord", placeholder: "https://discord.com/api/webhooks/…", hint: "In Discord: edit the channel, then Integrations, Webhooks." },
  { value: "WEBHOOK", label: "Webhook", placeholder: "https://example.com/alerts", hint: "Receives a signed POST with JSON." },
];

function AddChannel({ base, onClose, onAdded }: { base: string; onClose: () => void; onAdded: () => Promise<unknown> }) {
  const [kind, setKind] = useState<ChannelKind>("SLACK");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [problem, setProblem] = useState<{ field?: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const about = KINDS.find((entry) => entry.value === kind)!;

  if (secret) {
    return (
      <>
        <p className="text-sm text-muted-foreground text-pretty">
          Messages are signed with this key. Copy it now, it is not shown again. The <code className="font-mono text-xs text-foreground">Avadhi-Signature</code> header is <code className="font-mono text-xs text-foreground">t=time,v1=signature</code>, where the signature is the HMAC-SHA256 of the time, a dot and the body.
        </p>
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-border p-2 pl-3">
          <code className="min-w-0 flex-1 truncate font-mono text-xs">{secret}</code>
          <CopyButton text={secret} />
        </div>
        <div className="mt-5 flex justify-end">
          <button type="button" className={button.primary} onClick={onClose}>
            Done
          </button>
        </div>
      </>
    );
  }
  return (
    <form
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setProblem(null);
        try {
          const added = await send<{ secret: string | null }>("POST", base, { kind, name, url });
          await onAdded();
          toast.success("Channel added");
          if (added.secret) setSecret(added.secret);
          else onClose();
        } catch (error) {
          setProblem(error instanceof ApiError ? { field: error.field, message: error.message } : { message: "Something went wrong. Try again." });
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="mb-1.5 text-sm font-medium">Kind</p>
      <Select aria-label="Kind" value={kind} onChange={setKind} options={KINDS.map(({ value, label }) => ({ value, label }))} />
      <Field className="mt-4" label="Name" placeholder="#alerts" value={name} maxLength={40} autoComplete="off" onChange={(event) => setName(event.target.value)} error={problem?.field === "name" ? problem.message : null} />
      <Field className="mt-2" label="Address" placeholder={about.placeholder} hint={about.hint} value={url} inputMode="url" autoCapitalize="none" autoComplete="off" spellCheck={false} onChange={(event) => setUrl(event.target.value)} error={problem?.field === "url" ? problem.message : null} />
      <p role="alert" className="mt-1 min-h-5 text-sm text-red-600 dark:text-red-400">
        {problem && problem.field !== "name" && problem.field !== "url" ? problem.message : ""}
      </p>
      <div className="mt-2 flex justify-end gap-2">
        <button type="button" className={button.ghost} onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className={button.primary} disabled={busy || !name.trim() || !url.trim()}>
          <BusyLabel busy={busy} working="Adding…">
            Add channel
          </BusyLabel>
        </button>
      </div>
    </form>
  );
}
