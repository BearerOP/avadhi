"use client";

import { useState } from "react";
import Link from "next/link";
import { Bell, Check, CircleAlert, MessageSquare, TriangleAlert, UserX } from "lucide-react";
import { toast } from "sonner";
import { ApiError, send } from "../../lib/api";
import { someNames, type IncidentDto } from "../../lib/alerts";
import { formatDateTime, formatDuration, hostOf } from "../../lib/format";
import { useOrgPath } from "../../lib/org";
import { useApi, useNow, useRefreshLists } from "../../lib/use-data";
import EmptyState from "../app/EmptyState";
import Page from "../app/Page";
import ConfirmDialog from "../dashboard/ConfirmDialog";
import { StatusDot } from "../uptime/Status";
import { BusyLabel } from "../ui/controls";
import { button, inputClass, small } from "../ui/styles";
import { Tag } from "./IncidentList";

type Event = IncidentDto["events"][number];

export default function IncidentView({ id }: { id: string }) {
  const path = useOrgPath();
  const now = useNow(1_000);
  const { data, error, mutate } = useApi<IncidentDto>(`/incident/${id}`, { refreshInterval: (current) => (current?.resolvedAt ? 0 : 5_000) });
  const refreshLists = useRefreshLists();
  const [busy, setBusy] = useState<string | null>(null);
  const [closing, setClosing] = useState(false);

  if (!data && error) {
    const missing = error.status === 404;
    return (
      <Shell body="full">
        <EmptyState
          drawing="missing"
          title={missing ? "This incident does not exist" : "The incident could not be loaded"}
          action={
            missing ? (
              <Link href={path("/incidents")} className={button.secondary}>
                All incidents
              </Link>
            ) : (
              <button type="button" className={button.secondary} onClick={() => mutate()}>
                Try again
              </button>
            )
          }
        >
          {missing ? "Its monitor may have been deleted, or it belongs to a team you are not in." : error.message}
        </EmptyState>
      </Shell>
    );
  }
  if (!data) {
    return (
      <Shell>
        <div className="animate-pulse" aria-hidden="true">
          <div className="h-8 w-64 rounded bg-foreground/10" />
          <div className="mt-2 h-4 w-48 rounded bg-foreground/[0.07]" />
          <div className="mt-6 h-56 rounded-2xl bg-foreground/[0.05]" />
        </div>
      </Shell>
    );
  }

  const act = async (action: string, done: string) => {
    setBusy(action);
    try {
      await send("POST", `/incident/${id}/${action}`);
      await refreshLists();
      toast.success(done);
    } catch (problem) {
      toast.error(problem instanceof ApiError ? problem.message : "Something went wrong. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const open = !data.resolvedAt;
  const lasted = (data.resolvedAt ? new Date(data.resolvedAt).getTime() : now) - new Date(data.startedAt).getTime();
  const state = !open ? (data.test ? "Test over" : "Over") : data.acknowledgedAt ? `${data.acknowledgedBy ?? "Someone"} is on it` : data.test ? "Test running" : "Nobody is on it yet";
  const wait = data.next && now ? Math.max(0, new Date(data.next.at).getTime() - now) : null;

  return (
    <Shell
      title={
        <>
          <StatusDot state={!open || data.test ? "pending" : "down"} pulse={open && !data.test} />
          <span className="truncate" title={data.monitor.name}>
            {data.monitor.name}
          </span>
          {data.test && <Tag>Test</Tag>}
        </>
      }
      actions={
        open && (
          <>
            {data.canStepAside && (
              <button type="button" className={`${button.ghost} ${small}`} disabled={busy !== null} onClick={() => act("unavailable", "You are left out of this incident")}>
                <BusyLabel busy={busy === "unavailable"} working="Passing on…">
                  I&apos;m unavailable
                </BusyLabel>
              </button>
            )}
            {data.canOperate && (
              <button type="button" className={`${button.secondary} ${small}`} disabled={busy !== null} onClick={() => (data.test ? act("resolve", "Test ended") : setClosing(true))}>
                {data.test ? "End test" : "Close"}
              </button>
            )}
            {data.canOperate && !data.acknowledgedAt && (
              <button type="button" className={`${button.primary} ${small}`} disabled={busy !== null} onClick={() => act("ack", "Acknowledged")}>
                <BusyLabel busy={busy === "ack"} working="Acknowledging…">
                  Acknowledge
                </BusyLabel>
              </button>
            )}
          </>
        )
      }
    >
      <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
        <Link href={path(`/m/${data.monitor.id}`)} title={data.monitor.name} className="max-w-full truncate rounded-md font-medium text-foreground underline decoration-foreground/20 underline-offset-4 outline-none hover:decoration-foreground/50 focus-visible:ring-2 focus-visible:ring-brand/50">
          {data.monitor.name}
        </Link>
        <span className="truncate">
          · {hostOf(data.monitor.url)}
          {data.project && data.project !== data.monitor.name ? ` · ${data.project}` : ""}
        </span>
      </p>

      <dl className="mt-5 grid grid-cols-2 gap-px overflow-clip rounded-xl border border-border bg-border sm:grid-cols-4">
        <Figure label="State" value={state} />
        <Figure label={open ? "So far" : "Lasted"} value={now || !open ? formatDuration(lasted) : ""} />
        <Figure label="Began" value={formatDateTime(data.startedAt)} />
        <Figure label="Cause" value={data.cause || "It did not answer"} />
      </dl>
      {data.next && wait !== null && (
        <p className="mt-3 text-sm text-muted-foreground text-pretty">
          {`${data.next.who.length > 0 ? someNames(data.next.who) : "The next level"} ${data.next.who.length === 1 ? "is" : "are"} told ${wait < 60_000 ? "in less than a minute" : `in ${formatDuration(wait)}`} if nobody acknowledges.`}
        </p>
      )}

      <section className="mt-10">
        <h2 className="mb-5 text-base font-semibold">Timeline</h2>
        <ol>
          {data.events.map((event, index) => (
            <Entry key={event.id} event={event} last={index === data.events.length - 1} />
          ))}
        </ol>
        {data.canOperate && <Comment id={id} onAdded={() => mutate()} />}
      </section>

      <ConfirmDialog
        open={closing}
        onClose={() => setClosing(false)}
        title="Close this incident?"
        body="Everyone who was alerted is told. If the monitor keeps failing its checks, a new incident opens."
        action="Close incident"
        onConfirm={async () => {
          await send("POST", `/incident/${id}/resolve`);
          await refreshLists();
          toast.success("Incident closed");
        }}
      />
    </Shell>
  );
}

function Shell({ title = "Incident", body = "narrow", actions, children }: { title?: React.ReactNode; body?: "narrow" | "full"; actions?: React.ReactNode; children: React.ReactNode }) {
  const path = useOrgPath();
  return (
    <Page body={body} title={title} crumbs={[{ label: "Incidents", href: path("/incidents") }]} actions={actions}>
      {children}
    </Page>
  );
}

function Figure({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0 bg-surface px-4 py-3">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 line-clamp-2 text-sm font-medium tabular-nums [overflow-wrap:anywhere]" title={value}>
        {value}
      </dd>
    </div>
  );
}

const LOOK: Record<string, { icon: typeof Bell; tone: string }> = {
  opened: { icon: CircleAlert, tone: "text-red-600 dark:text-red-400" },
  told: { icon: Bell, tone: "text-muted-foreground" },
  failed: { icon: TriangleAlert, tone: "text-amber-700 dark:text-amber-400" },
  acknowledged: { icon: Check, tone: "text-brand" },
  unavailable: { icon: UserX, tone: "text-muted-foreground" },
  resolved: { icon: Check, tone: "text-brand" },
  comment: { icon: MessageSquare, tone: "text-muted-foreground" },
};

function words({ kind, actor, text, level }: Event): { title: string; detail?: string } {
  switch (kind) {
    case "opened":
      return actor ? { title: `${actor} started a test` } : { title: "It went down", detail: text };
    case "told":
      return { title: level ? `Level ${level} was told` : "Told", detail: text };
    case "failed":
      return { title: "Not everyone could be reached", detail: text };
    case "acknowledged":
      return { title: `${actor ?? "Someone"} acknowledged it` };
    case "unavailable":
      return { title: `${actor ?? "Someone"} is unavailable` };
    case "resolved":
      return actor ? { title: `${actor} ${text === "Ended the test" ? "ended the test" : "closed it"}` } : { title: text || "It is over" };
    default:
      return { title: actor ?? "Someone", detail: text };
  }
}

function Entry({ event, last }: { event: Event; last: boolean }) {
  const { icon: Icon, tone } = LOOK[event.kind] ?? LOOK.told!;
  const { title, detail } = words(event);
  return (
    <li className="relative flex gap-3 pb-6">
      {!last && <span aria-hidden="true" className="absolute bottom-0 left-4 top-8 w-px -translate-x-1/2 bg-border" />}
      <span className={`grid size-8 shrink-0 place-items-center rounded-full border border-border bg-surface ${tone}`}>
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1 pt-1.5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4">
          <p className="min-w-0 text-sm font-medium [overflow-wrap:anywhere]">{title}</p>
          <time dateTime={event.at} className="text-xs tabular-nums text-muted-foreground">
            {formatDateTime(event.at)}
          </time>
        </div>
        {detail && (
          <p className={`text-sm [overflow-wrap:anywhere] ${event.kind === "comment" ? "mt-1.5 whitespace-pre-wrap rounded-xl border border-border bg-surface px-3.5 py-2.5" : "mt-0.5 text-muted-foreground"}`}>{detail}</p>
        )}
      </div>
    </li>
  );
}

function Comment({ id, onAdded }: { id: string; onAdded: () => Promise<unknown> }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const add = async () => {
    if (busy || !text.trim()) return;
    setBusy(true);
    setProblem("");
    try {
      await send("POST", `/incident/${id}/comments`, { text });
      setText("");
      await onAdded();
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="sm:pl-11"
      onSubmit={(event) => {
        event.preventDefault();
        void add();
      }}
    >
      <textarea
        aria-label="Comment"
        placeholder="What did you find?"
        rows={3}
        maxLength={2000}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void add();
        }}
        className={`${inputClass} !h-auto resize-y !rounded-xl bg-surface py-2.5 leading-6`}
      />
      <div className="mt-2 flex items-center justify-between gap-3">
        <p role="alert" className="min-h-5 text-sm text-red-600 dark:text-red-400">
          {problem}
        </p>
        <button type="submit" className={button.secondary} disabled={busy || !text.trim()}>
          <BusyLabel busy={busy} working="Adding…">
            Comment
          </BusyLabel>
        </button>
      </div>
    </form>
  );
}
