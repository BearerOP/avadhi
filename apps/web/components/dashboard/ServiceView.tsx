"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Bell, BellRing, Download, ExternalLink, MoreHorizontal, Pause, Pencil, Play, RefreshCw, Trash2 } from "lucide-react";
import { useApi, useNow, useOverview, useRefreshLists, useServiceDetail } from "../../lib/use-data";
import { useOrgPath } from "../../lib/org";
import EscalationDialog from "./EscalationDialog";
import TestAlert from "../alerts/TestAlert";
import type { LevelWho } from "../../lib/alerts";
import { send } from "../../lib/api";
import { formatDateTime, formatDuration, formatMs, formatPercent, hostOf, timeAgo } from "../../lib/format";
import { RANGE_KEYS, type CheckRow, type Incident, type RangeKey } from "../../lib/types";
import { everyText, isHttp, kindOf } from "../../lib/monitor";
import { StatusDot, STATE_LABEL } from "../uptime/Status";
import UptimeBars from "../uptime/UptimeBars";
import EmptyState from "../app/EmptyState";
import Page from "../app/Page";
import Menu from "../ui/Menu";
import { Segmented } from "../ui/controls";
import { button, small } from "../ui/styles";
import ConfirmDialog from "./ConfirmDialog";
import SitePreview from "./SitePreview";
import PageOutline from "./PageOutline";

// The chart brings a drawing library and shaders of its own: they load with it,
// after the figures, into a space of the same height.
const ChartMissing = () => (
  <p className="grid h-60 place-items-center text-sm text-muted-foreground">The chart could not load. Reload the page to try again.</p>
);
const ResponseChart = dynamic(() => import("../uptime/ResponseChart").catch(() => ({ default: ChartMissing })), {
  ssr: false,
  loading: () => <div className="h-60" aria-hidden="true" />,
});

const RANGE_OPTIONS = RANGE_KEYS.map((value) => ({ value, label: value }));
const RANGE_WORDS: Record<RangeKey, string> = {
  "24h": "last 24 hours",
  "7d": "last 7 days",
  "30d": "last 30 days",
  "90d": "last 90 days",
};

export default function ServiceView({ id }: { id: string }) {
  const [range, setRange] = useState<RangeKey>("24h");
  const { data, error, mutate } = useServiceDetail(id, range);
  const { data: overview } = useOverview();
  const refreshLists = useRefreshLists();
  const router = useRouter();
  const now = useNow();
  const path = useOrgPath();
  const [deleting, setDeleting] = useState(false);
  // Just deleted here: its page is being left, and is not reported missing.
  const [deleted, setDeleted] = useState(false);
  const [alerts, setAlerts] = useState(false);
  const [testing, setTesting] = useState(false);
  // The stored incident: who has been told so far, and whether someone is on it.
  const alerting = useApi<OpenIncident>(`/website/${id}/incident`, { refreshInterval: 30_000 });
  const [allChecks, setAllChecks] = useState(false);

  if (!data || deleted) {
    if (error && !deleted) {
      const missing = error.status === 404;
      return (
        <Page body="full" title="Monitor" crumbs={[{ label: "Monitors", href: path() }]}>
          <EmptyState
            drawing="missing"
            title={missing ? "This monitor does not exist" : "The monitor could not be loaded"}
            action={
              missing ? (
                <Link href={path()} className={button.secondary}>
                  All monitors
                </Link>
              ) : (
                <button type="button" className={button.secondary} onClick={() => mutate()}>
                  Try again
                </button>
              )
            }
          >
            {missing ? "It may have been deleted, or it belongs to a team you are not in." : error.message}
          </EmptyState>
        </Page>
      );
    }
    return (
      <Shell>
        <ViewSkeleton />
      </Shell>
    );
  }

  const { service, stats, incidents, checks, series, previous, canOperate } = data;
  // While another range loads, the previous one is still on screen.
  const stale = data.range !== range;
  const ongoing = incidents.find((incident) => incident.resolvedAt === null);
  const shownChecks = allChecks ? checks : checks.slice(0, 12);

  const projectName = overview?.projects?.find((project) => project.id === service.projectId)?.name;

  return (
    <Shell
      project={projectName && projectName !== service.name ? { id: service.projectId!, name: projectName } : undefined}
      title={
        <>
          <StatusDot state={service.status} pulse />
          <span className="truncate" title={service.name}>
            {service.name}
          </span>
        </>
      }
      actions={
        <>
          {service.projectId && canOperate && (
            <IconButton label="Alerts and escalation" onClick={() => setAlerts(true)}>
              <Bell />
            </IconButton>
          )}
          {canOperate && service.paused?.by !== "project" && (
            <IconButton
              label={service.paused ? "Resume" : "Pause"}
              onClick={async () => {
                try {
                  await send("PUT", `/website/${service.id}/paused`, { paused: !service.paused });
                  toast.success(service.paused ? "Monitored again" : "Paused. It is not checked and alerts nobody.");
                  await refreshLists();
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : "Something went wrong. Try again.");
                }
              }}
            >
              {service.paused ? <Play /> : <Pause />}
            </IconButton>
          )}
          {canOperate && (
            <IconButton label="Edit" onClick={() => router.push(path(`/m/${service.id}/edit`))}>
              <Pencil />
            </IconButton>
          )}
          <Menu
            label="More"
            align="end"
            className={ICON}
            items={[
              {
                label: "Refresh",
                icon: <RefreshCw />,
                onSelect: async () => {
                  await mutate();
                  toast.success("Up to date");
                },
              },
              ...(checks.length ? [{ label: "Download recent checks", icon: <Download />, onSelect: () => downloadCsv(service.name, checks) }] : []),
              ...(canOperate && alerting.data?.who ? [{ label: "Send a test alert", icon: <BellRing />, onSelect: () => setTesting(true) }] : []),
              ...(canOperate ? [{ label: "Delete monitor", icon: <Trash2 />, danger: true, separated: true, onSelect: () => setDeleting(true) }] : []),
            ]}
          >
            <MoreHorizontal />
          </Menu>
        </>
      }
    >
      <section id="overview" data-outline="Overview">
      <p className="flex max-w-full flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
        {isHttp(service.type) ? (
          <a href={service.url} target="_blank" rel="noreferrer" title={service.url} className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md text-foreground outline-none transition-colors hover:text-brand-strong focus-visible:ring-2 focus-visible:ring-brand/50">
            <span className="truncate">{hostOf(service.url)}</span>
            <ExternalLink className="size-3.5 shrink-0 text-muted-foreground" />
          </a>
        ) : (
          <span className="truncate text-foreground">{hostOf(service.url)}</span>
        )}
        <span>
          · {kindOf(service.type)}, {everyText(service.intervalSeconds)}
        </span>
      </p>

      <p
        className={`mt-4 rounded-xl border px-4 py-3 text-sm ${
          service.status === "down"
            ? "border-red-500/30 bg-red-500/[0.06] text-foreground"
            : "border-border bg-surface text-muted-foreground"
        }`}
      >
        <span className="font-medium text-foreground">{service.confirming ? "Checking again" : STATE_LABEL[service.status]}</span>
        {service.status === "down" && (
          <>
            {ongoing && now ? ` for ${formatDuration(now - new Date(ongoing.startedAt).getTime())}` : ""}
            {` · ${service.lastError || "It does not answer"}`}
          </>
        )}
        {service.confirming
          ? ` · the last check failed: ${service.lastError || "it did not answer"}`
          : service.status === "up" && ` · answered ${service.lastStatusCode ? `${service.lastStatusCode} ` : ""}in ${formatMs(service.lastResponseMs)}`}
        {service.paused && now ? ` ${service.paused.by === "project" ? "with its project " : ""}${timeAgo(service.paused.since, now)}. It is not checked and alerts nobody` : ""}
        {service.status === "pending"
          ? ". The first check runs in a few seconds."
          : now
            ? ` · checked ${timeAgo(service.lastCheckedAt, now)}`
            : ""}
      </p>

      {service.status === "down" && alerting.data?.open && (
        <div className="mt-2 flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border border-border bg-surface px-4 py-2 text-sm">
          <p className="text-muted-foreground">
            <span className="font-medium text-foreground">
              Level {Math.max(1, alerting.data.open.level)} of {Math.max(alerting.data.levels, alerting.data.open.level)}
            </span>
            {` · ${alerting.data.open.notified} told`}
            {alerting.data.open.acknowledgedAt ? ` · ${alerting.data.open.acknowledgedBy ?? "someone"} is on it` : ""}
          </p>
          <div className="flex gap-2">
          <Link href={path(`/incidents/${alerting.data.open.id}`)} className={`${button.ghost} ${small}`}>
            View incident
          </Link>
          {canOperate && !alerting.data.open.acknowledgedAt && (
            <button
              type="button"
              className={`${button.secondary} ${small}`}
              onClick={async () => {
                try {
                  await send("POST", `/incident/${alerting.data!.open!.id}/ack`);
                  toast.success("Acknowledged. It will not be escalated further.");
                  await refreshLists();
                } catch (error) {
                  toast.error(error instanceof Error ? error.message : "Something went wrong. Try again.");
                }
              }}
            >
              Acknowledge
            </button>
          )}
          </div>
        </div>
      )}

      {isHttp(service.type) && <SitePreview id={service.id} url={service.url} />}

      <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-6">
        <Figure label="Uptime, 24 hours" value={formatPercent(service.uptime.d1)} />
        <Figure label="7 days" value={formatPercent(service.uptime.d7)} />
        <Figure label="30 days" value={formatPercent(service.uptime.d30)} />
        <Figure label="90 days" value={formatPercent(service.uptime.d90)} />
        <Figure label="Response, 24 hours" value={formatMs(service.avgResponseMs)} />
        <Figure label="Incidents, 30 days" value={String(service.incidents30d)} />
      </dl>
      </section>

      <Section title="History">
        <UptimeBars days={service.days} caption={service.uptime.d90 === null ? "" : `${formatPercent(service.uptime.d90)} uptime`} />
      </Section>

      <Section
        title="Response time"
        aside={<Segmented label="Time range" value={range} options={RANGE_OPTIONS} onChange={setRange} />}
      >
        <ResponseChart series={series} previous={previous} range={data.range} stale={stale} paused={service.paused !== null} lastCheckedAt={service.lastCheckedAt} pauses={data.pauses} intervalSeconds={service.intervalSeconds} />
        <dl
          className={`mt-4 flex flex-wrap gap-x-8 gap-y-3 border-t border-border pt-4 transition-opacity duration-200 ${stale ? "opacity-50" : ""}`}
        >
          <Figure small label="Average" value={formatMs(stats.avgMs)} />
          <Figure small label={stats.approximate ? "95th percentile, about" : "95th percentile"} value={formatMs(stats.p95Ms)} />
          <Figure small label="Fastest" value={formatMs(stats.minMs)} />
          <Figure small label="Slowest" value={formatMs(stats.maxMs)} />
          <Figure small label="Checks" value={stats.checks.toLocaleString("en")} />
          <Figure small label="Failed" value={stats.failed.toLocaleString("en")} />
        </dl>
      </Section>

      <Section title="Incidents" note={`In the ${RANGE_WORDS[data.range]}`}>
        {incidents.length === 0 ? (
          <p className="text-sm text-muted-foreground">No downtime in the {RANGE_WORDS[data.range]}.</p>
        ) : (
          <ul className="divide-y divide-border">
            {incidents.map((incident) => (
              <IncidentRow key={incident.id} incident={incident} now={now} />
            ))}
          </ul>
        )}
      </Section>

      <Section title="Recent checks" note={checks.length ? `Latest ${checks.length}` : undefined}>
        {checks.length === 0 ? (
          <p className="text-sm text-muted-foreground">No checks recorded yet.</p>
        ) : (
          <>
            <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
              <table className="w-full min-w-[34rem] text-left text-sm">
                <thead className="text-xs text-muted-foreground">
                  <tr className="[&>th]:pb-2 [&>th]:font-normal">
                    <th>Time</th>
                    <th>Result</th>
                    <th className="text-right">Response</th>
                    <th className="pl-6">Region</th>
                    <th>Detail</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {shownChecks.map((check) => (
                    <tr key={check.id} className="[&>td]:py-2">
                      <td className="whitespace-nowrap text-muted-foreground">{formatDateTime(check.at)}</td>
                      <td className="whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <StatusDot state={check.status === "UP" ? "up" : check.status === "DOWN" ? "down" : "pending"} />
                          <span className="font-mono">{check.statusCode || "–"}</span>
                        </span>
                      </td>
                      <td className="whitespace-nowrap text-right font-mono">{check.status === "UP" ? formatMs(check.ms) : "–"}</td>
                      <td className="whitespace-nowrap pl-6 font-mono text-xs text-muted-foreground">{check.region}</td>
                      <td className="max-w-56 truncate text-muted-foreground" title={check.error ?? check.statusText}>
                        {check.error ?? check.statusText}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {checks.length > 12 && (
              <button type="button" className={`${button.ghost} -ml-3 mt-2 ${small} text-[13px]`} onClick={() => setAllChecks((value) => !value)}>
                {allChecks ? "Show fewer" : `Show all ${checks.length}`}
              </button>
            )}
          </>
        )}
      </Section>

      <EscalationDialog projectId={alerts ? service.projectId : null} onClose={() => setAlerts(false)} />
      {alerting.data?.who && <TestAlert open={testing} onClose={() => setTesting(false)} monitor={service} levels={alerting.data.who} />}
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title={`Delete ${service.name}?`}
        body="Its checks and history are removed, and it disappears from any status page that lists it. This cannot be undone."
        action="Delete monitor"
        onConfirm={async () => {
          await send("DELETE", `/website/${service.id}`);
          toast.success("Monitor deleted");
          setDeleted(true);
          router.replace(path());
          void refreshLists();
        }}
      />
    </Shell>
  );
}

function Shell({ title = "Monitor", project, actions, children }: { title?: React.ReactNode; project?: { id: string; name: string }; actions?: React.ReactNode; children: React.ReactNode }) {
  const path = useOrgPath();
  return (
    <Page title={title} crumbs={[{ label: "Monitors", href: path() }, ...(project ? [{ label: project.name, href: path(`?project=${project.id}`) }] : [])]} actions={actions}>
      {children}
      <PageOutline />
    </Page>
  );
}

function Section({ title, note, aside, children }: { title: string; note?: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="mt-10 scroll-mt-24" id={title.toLowerCase().replace(/\s+/g, "-")} data-outline={title}>
      <div className="mb-4 flex min-h-8 items-center justify-between gap-4">
        <h2 className="text-base font-semibold">
          {title}
          {note && <span className="ml-2 text-sm font-normal text-muted-foreground">{note}</span>}
        </h2>
        {aside}
      </div>
      {children}
    </section>
  );
}

function Figure({ label, value, small = false }: { label: string; value: string; small?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="truncate text-xs text-muted-foreground">{label}</dt>
      <dd className={`mt-0.5 font-mono tabular-nums text-foreground ${small ? "text-sm" : "text-xl font-medium tracking-tight"}`}>{value}</dd>
    </div>
  );
}

interface OpenIncident {
  levels: number;
  who: LevelWho[];
  open: { id: string; startedAt: string; acknowledgedAt: string | null; acknowledgedBy: string | null; level: number; notified: number } | null;
}

const ICON =
  "relative grid size-8 place-items-center rounded-lg text-muted-foreground outline-none transition-[background-color,color,scale] duration-150 after:absolute after:-inset-1 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 active:scale-[0.96] disabled:pointer-events-none disabled:opacity-40 max-md:size-9 [&_svg]:size-4";

function IconButton({ label, children, ...props }: { label: string; children: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={ICON}
      {...props}
    >
      {children}
    </button>
  );
}

function IncidentRow({ incident, now }: { incident: Incident; now: number }) {
  const path = useOrgPath();
  const started = new Date(incident.startedAt).getTime();
  const ended = incident.resolvedAt ? new Date(incident.resolvedAt).getTime() : null;
  return (
    <li>
      <Link href={path(`/incidents/${incident.id}`)} className="-mx-3 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1 rounded-lg px-3 py-3 outline-none transition-colors duration-150 hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-brand/50">
      <div className="min-w-0">
        <p className="flex items-center gap-2 text-sm font-medium text-foreground">
          <StatusDot state={ended ? "pending" : "down"} />
          {ended ? "Resolved" : "Ongoing"}
          <span className="font-normal text-muted-foreground">
            {incident.reason || (incident.statusCode ? `HTTP ${incident.statusCode}` : "No response")}
          </span>
        </p>
        <p className="mt-0.5 pl-4 text-xs text-muted-foreground">
          {formatDateTime(incident.startedAt)}
          {incident.resolvedAt ? ` to ${formatDateTime(incident.resolvedAt)}` : ""}
        </p>
      </div>
      <p className="pl-4 font-mono text-sm text-foreground">
        {ended ? formatDuration(ended - started) : now ? formatDuration(now - started) : ""}
      </p>
      </Link>
    </li>
  );
}

function ViewSkeleton() {
  return (
    <div className="animate-pulse">
      <div className="h-5 w-56 rounded bg-foreground/10" />
      <div className="mt-4 h-[46px] rounded-xl bg-foreground/[0.05]" />
      <div className="mt-6 grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-6">
        {Array.from({ length: 6 }, (_, index) => (
          <div key={index}>
            <div className="h-3 w-20 rounded bg-foreground/[0.07]" />
            <div className="mt-2 h-6 w-16 rounded bg-foreground/10" />
          </div>
        ))}
      </div>
      <div className="mt-10 h-6 w-24 rounded bg-foreground/10" />
      <div className="mt-5 h-9 rounded-[3px] bg-foreground/[0.07]" />
      <div className="mt-12 h-6 w-32 rounded bg-foreground/10" />
      <div className="mt-5 h-[220px] rounded-xl bg-foreground/[0.05]" />
    </div>
  );
}

// A cell that starts with =, +, - or @ would run as a formula in a
// spreadsheet. Error text comes from the monitored site, so it is defused.
const csvCell = (value: string | number) => {
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
};

function downloadCsv(name: string, checks: CheckRow[]) {
  const rows = [
    ["time_utc", "result", "status_code", "response_ms", "region", "detail"],
    ...checks.map((check) => [check.at, check.status, check.statusCode ?? "", check.ms, check.region, check.error ?? check.statusText]),
  ];
  const blob = new Blob([rows.map((row) => row.map(csvCell).join(",")).join("\n")], { type: "text/csv" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "service"}-checks.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}

