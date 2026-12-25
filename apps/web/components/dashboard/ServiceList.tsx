"use client";

import { useState } from "react";
import Link from "next/link";
import { Bell, ChevronRight, MoreHorizontal, Pause, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useNow, useOverview } from "../../lib/use-data";
import { useOrgPath } from "../../lib/org";
import { formatMs, formatPercent, hostOf, timeAgo } from "../../lib/format";
import { groupByProject, type ProjectGroup, type ServiceSummary } from "../../lib/types";
import { ApiError, send } from "../../lib/api";
import { isHttp, kindOf } from "../../lib/monitor";
import Dialog from "../ui/Dialog";
import Menu from "../ui/Menu";
import { Field } from "../ui/controls";
import ConfirmDialog from "./ConfirmDialog";
import EscalationDialog from "./EscalationDialog";
import { StatusDot } from "../uptime/Status";
import UptimeBars from "../uptime/UptimeBars";
import { button } from "../ui/styles";
import { ServiceIndex } from "./DashboardIndex";

// One grid for the header, the rows and the placeholders, so the columns
// cannot drift apart and loading does not move anything.
const GRID =
  "grid items-center gap-x-5 gap-y-3 px-4 sm:px-5 grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[minmax(0,13rem)_minmax(0,1fr)_4.5rem_4.5rem_1rem]";

export default function ServiceList() {
  const { data, error, isLoading, mutate } = useOverview();
  const now = useNow();
  const path = useOrgPath();
  const [renaming, setRenaming] = useState<ProjectGroup | null>(null);
  const [removing, setRemoving] = useState<ProjectGroup | null>(null);
  const [alerts, setAlerts] = useState<string | null>(null);

  const services = data?.services;
  const operable = new Set(data?.teams.filter((team) => team.canOperate).map((team) => team.id));
  const mayAdd = operable.size > 0;
  // With several teams, each has its own list under its name.
  const groups = data ? groupByProject(data) : [];
  const lists = data
    ? data.teams.map((team) => ({ team, groups: groups.filter((group) => group.project.teamId === team.id) })).filter((entry) => entry.groups.length > 0)
    : [];
  const down = services?.filter((service) => service.status === "down") ?? [];
  const reporting = services?.filter((service) => service.status === "up" || service.status === "down") ?? [];
  const paused = services?.filter((service) => service.status === "paused").length ?? 0;

  return (
    <main className="mx-auto w-full max-w-5xl px-4 pb-20 pt-8 sm:px-6 sm:pt-10">
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Monitors</h1>
          <p className="mt-1 flex min-h-5 items-center gap-2 text-sm text-muted-foreground">
            {services === undefined ? (
              !error && <span className="h-3.5 w-44 animate-pulse rounded bg-foreground/[0.07]" />
            ) : services.length === 0 ? (
              "Nothing is being monitored yet."
            ) : reporting.length === 0 ? (
              paused === services.length ? "Everything is paused." : "Waiting for the first checks."
            ) : (
              <>
                <StatusDot state={down.length ? "down" : "up"} pulse />
                <span className="truncate">
                  {down.length === 0
                    ? reporting.length === 1 ? "The monitor is up" : `All ${reporting.length} monitors are up`
                    : `${down.length} of ${reporting.length} ${reporting.length === 1 ? "monitor is" : "monitors are"} down`}
                  {paused > 0 && ` · ${paused} paused`}
                  <span className="max-sm:hidden">{data && now ? ` · updated ${timeAgo(data.generatedAt, now)}` : ""}</span>
                </span>
              </>
            )}
          </p>
        </div>
        {mayAdd && (
          <Link href={path("/new")} className={button.primary}>
            <Plus />
            Add monitor
          </Link>
        )}
      </div>

      {services && services.length > 0 ? (
        lists.map(({ team, groups: owned }) => (
          <div key={team.id} className="mt-6">
            {data!.teams.length > 1 && <h2 className="mb-2.5 truncate text-sm font-medium text-muted-foreground">{team.name}</h2>}
            <Panel label={data!.teams.length > 1 ? `Monitors of ${team.name}` : "Monitors"}>
              <ul className="divide-y divide-border">
                {owned.map((group) =>
                  group.single ? (
                    <Row key={group.project.id} service={group.services[0]!} />
                  ) : (
                    <ProjectRows
                      key={group.project.id}
                      group={group}
                      canOperate={operable.has(team.id)}
                      onPause={async () => {
                        const pause = !group.project.paused;
                        try {
                          await send("PUT", `/project/${group.project.id}/paused`, { paused: pause });
                          toast.success(pause ? `${group.project.name} is paused` : `${group.project.name} is monitored again`);
                          await mutate();
                        } catch (error) {
                          toast.error(error instanceof Error ? error.message : "Something went wrong. Try again.");
                        }
                      }}
                      onAlerts={() => setAlerts(group.project.id)}
                      onRename={() => setRenaming(group)}
                      onRemove={() => setRemoving(group)}
                    />
                  )
                )}
              </ul>
            </Panel>
          </div>
        ))
      ) : (
        <div className="mt-6">
          <Panel label="Monitors">
            {services ? (
              <div className="px-5 py-16 text-center">
                <p className="text-base font-medium text-foreground">{mayAdd ? "Add your first monitor" : "No monitors yet"}</p>
                <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground text-pretty">
                  {mayAdd ? "Give Avadhi an address. It is checked around the clock, and its history builds up here." : "Your teams have none yet, or you are not in a team. An admin can add you to one."}
                </p>
                {mayAdd && (
                  <Link href={path("/new")} className={`${button.primary} mt-5`}>
                    <Plus />
                    Add monitor
                  </Link>
                )}
              </div>
            ) : error ? (
              <div className="px-5 py-14 text-center">
                <p className="text-sm text-foreground">{error.message ?? "The monitors could not be loaded."}</p>
                <button type="button" className={`${button.secondary} mt-4`} onClick={() => mutate()}>
                  Try again
                </button>
              </div>
            ) : (
              isLoading && Array.from({ length: 4 }, (_, index) => <RowSkeleton key={index} />)
            )}
          </Panel>
        </div>
      )}

      {services && services.length > 0 && (
        <p className="mt-3 text-xs text-muted-foreground">
          Uptime is the share of checks that passed in the last 30 days. Response is the average of the last 24 hours.
        </p>
      )}

      <ServiceIndex />
      <EscalationDialog projectId={alerts} onClose={() => setAlerts(null)} />
      <RenameProject group={renaming} onClose={() => setRenaming(null)} onSaved={() => mutate()} />
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        title={`Delete ${removing?.project.name ?? "project"}?`}
        body={`Its ${removing?.services.length === 1 ? "monitor is" : `${removing?.services.length ?? 0} monitors are`} removed with their checks and history, and they disappear from any status page that lists them. This cannot be undone.`}
        action="Delete project"
        onConfirm={async () => {
          if (!removing) return;
          await send("DELETE", `/project/${removing.project.id}`);
          toast.success("Project deleted");
          await mutate();
        }}
      />
    </main>
  );
}

/** The card a list of monitors sits in, with its column names. */
function Panel({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="overflow-clip rounded-2xl border border-border bg-surface" aria-label={label}>
      <div className={`${GRID} hidden h-10 border-b border-border text-xs text-muted-foreground md:grid`}>
        <span>Monitor</span>
        <span>Last 90 days</span>
        <span className="text-right">Uptime</span>
        <span className="text-right">Response</span>
        <span />
      </div>
      {children}
    </section>
  );
}

const ICON_BUTTON =
  "grid size-8 place-items-center rounded-lg text-muted-foreground outline-none transition-colors duration-150 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 [&_svg]:size-4";

/** A project and its services: one heading with the worst state, then a row each. */
function ProjectRows({ group, canOperate, onPause, onAlerts, onRename, onRemove }: { group: ProjectGroup; canOperate: boolean; onPause: () => void; onAlerts: () => void; onRename: () => void; onRemove: () => void }) {
  const { project, services } = group;
  const down = services.filter((service) => service.status === "down").length;
  const state = down ? "down" : services.some((service) => service.status === "up") ? "up" : "pending";
  const path = useOrgPath();
  return (
    <li>
      <div className="flex h-12 items-center gap-2.5 bg-foreground/[0.025] pl-4 pr-2 sm:pl-5 sm:pr-3">
        <StatusDot state={state} />
        <h3 className="min-w-0 truncate text-sm font-semibold text-foreground" title={project.name}>
          {project.name}
        </h3>
        <p className="shrink-0 text-xs text-muted-foreground">
          {services.length} {services.length === 1 ? "monitor" : "monitors"}
          {down > 0 && <span className="text-red-600 dark:text-red-400"> · {down} down</span>}
          {project.paused && " · paused"}
        </p>
        {canOperate && (
          <div className="ml-auto flex shrink-0 items-center">
            <Link href={path(`/new?project=${project.id}`)} className={ICON_BUTTON} aria-label={`Add a monitor to ${project.name}`} title="Add a monitor">
              <Plus />
            </Link>
            <Menu
              label={`More for ${project.name}`}
              align="end"
              className={ICON_BUTTON}
              items={[
                { label: "Alerts and escalation", icon: <Bell />, onSelect: onAlerts },
                { label: project.paused ? "Resume all monitors" : "Pause all monitors", icon: project.paused ? <Play /> : <Pause />, onSelect: onPause },
                { label: "Rename", icon: <Pencil />, onSelect: onRename },
                { label: "Delete project", icon: <Trash2 />, onSelect: onRemove, danger: true, separated: true },
              ]}
            >
              <MoreHorizontal />
            </Menu>
          </div>
        )}
      </div>
      <ul className="divide-y divide-border border-t border-border">
        {services.map((service) => (
          <Row key={service.id} service={service} nested />
        ))}
      </ul>
    </li>
  );
}

function RenameProject({ group, onClose, onSaved }: { group: ProjectGroup | null; onClose: () => void; onSaved: () => void }) {
  return (
    <Dialog open={group !== null} onClose={onClose} title="Rename project">
      {group && <RenameForm key={group.project.id} group={group} onClose={onClose} onSaved={onSaved} />}
    </Dialog>
  );
}

function RenameForm({ group, onClose, onSaved }: { group: ProjectGroup; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(group.project.name);
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);
  return (
    <form
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        if (saving) return;
        setSaving(true);
        setProblem("");
        try {
          await send("PATCH", `/project/${group.project.id}`, { name });
          toast.success("Project renamed");
          onSaved();
          onClose();
        } catch (error) {
          setProblem(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
        } finally {
          setSaving(false);
        }
      }}
    >
      <Field label="Name" value={name} maxLength={60} autoFocus autoComplete="off" onChange={(event) => setName(event.target.value)} error={problem || null} />
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" className={button.ghost} onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className={button.primary} disabled={saving || !name.trim()}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

function Row({ service, nested = false }: { service: ServiceSummary; nested?: boolean }) {
  const path = useOrgPath();
  return (
    <li>
      <Link
        href={path(`/m/${service.id}`)}
        className={`${GRID} group py-3.5 outline-none transition-colors duration-150 hover:bg-foreground/[0.025] focus-visible:bg-foreground/[0.04]`}
      >
        {/* Indented inside the name's own column, so the other columns stay in line. */}
        <div className={`flex min-w-0 items-start gap-2.5 ${nested ? "pl-[18px]" : ""}`}>
          <StatusDot state={service.status} className="mt-[7px]" />
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-foreground" title={service.name}>
              {service.name}
            </p>
            <p className="truncate text-xs text-muted-foreground" title={service.url}>
              {service.status === "down" ? (
                <span className="text-red-600 dark:text-red-400">Down · {service.lastError || "It does not answer"}</span>
              ) : (
                <>
                  {service.status === "paused" ? "Paused · " : service.confirming ? <span className="text-amber-700 dark:text-amber-400">Checking again · </span> : isHttp(service.type) ? "" : `${kindOf(service.type)} · `}
                  {hostOf(service.url)}
                </>
              )}
            </p>
          </div>
        </div>

        {/* On phones the figures sit beside the name and the bars take a row. */}
        <p className="text-right font-mono text-sm text-foreground md:hidden">
          {service.status === "pending" || service.status === "paused" ? <span className="font-sans text-xs text-muted-foreground">{service.status === "paused" ? "Paused" : "Pending"}</span> : formatPercent(service.uptime.d30)}
        </p>

        <UptimeBars days={service.days} size="sm" className={`col-span-2 md:col-span-1 ${service.status === "paused" ? "opacity-50" : ""}`} />

        <p className="hidden text-right font-mono text-sm text-foreground md:block">{formatPercent(service.uptime.d30)}</p>
        <p className="hidden text-right font-mono text-sm text-muted-foreground md:block">{formatMs(service.avgResponseMs)}</p>
        <ChevronRight className="hidden size-4 text-muted-foreground/60 transition-transform duration-150 group-hover:translate-x-0.5 md:block" />
      </Link>
    </li>
  );
}

function RowSkeleton() {
  return (
    <div className={`${GRID} animate-pulse border-b border-border py-3.5 last:border-b-0`}>
      <div className="flex items-start gap-2.5">
        <span className="mt-[7px] size-2 rounded-full bg-foreground/10" />
        <div>
          <div className="my-[3px] h-3.5 w-28 rounded bg-foreground/10" />
          <div className="my-[2px] h-3 w-36 rounded bg-foreground/[0.07]" />
        </div>
      </div>
      <div className="h-3.5 w-12 justify-self-end rounded bg-foreground/10 md:hidden" />
      <div className="col-span-2 h-6 rounded-[3px] bg-foreground/[0.07] md:col-span-1" />
      <div className="hidden h-3.5 w-12 justify-self-end rounded bg-foreground/10 md:block" />
      <div className="hidden h-3.5 w-12 justify-self-end rounded bg-foreground/[0.07] md:block" />
      <span className="hidden md:block" />
    </div>
  );
}
