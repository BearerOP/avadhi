"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { Bell, Check, Minus, MoreHorizontal, Pause, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useNow, useOpenIncidents, useOverview, useRefreshLists } from "../../lib/use-data";
import { useOrgPath } from "../../lib/org";
import { matches, useMonitorFilter } from "../../lib/monitor-filter";
import { formatMs, formatPercent, hostOf, timeAgo } from "../../lib/format";
import { groupByProject, type ProjectGroup, type ServiceSummary } from "../../lib/types";
import { ApiError, send } from "../../lib/api";
import { isHttp, kindOf } from "../../lib/monitor";
import EmptyState from "../app/EmptyState";
import Page, { GroupBar } from "../app/Page";
import Dialog from "../ui/Dialog";
import Menu from "../ui/Menu";
import { Field } from "../ui/controls";
import ConfirmDialog from "./ConfirmDialog";
import EscalationDialog from "./EscalationDialog";
import { IncidentRows } from "../incident/IncidentList";
import { BulkBar, FilterBar } from "./MonitorTools";
import { StatusDot } from "../uptime/Status";
import UptimeBars from "../uptime/UptimeBars";
import { button, small } from "../ui/styles";

// One grid for the header, the rows and the placeholders, so the columns
// cannot drift apart and loading does not move anything.
const GRID =
  "grid items-center gap-x-6 gap-y-3 px-4 md:px-6 grid-cols-[minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)_4.5rem_4.5rem]";

export default function ServiceList() {
  const { data, error, isLoading, mutate } = useOverview();
  const now = useNow();
  const path = useOrgPath();
  const [renaming, setRenaming] = useState<ProjectGroup | null>(null);
  const [removing, setRemoving] = useState<ProjectGroup | null>(null);
  const [alerts, setAlerts] = useState<string | null>(null);
  const open = useOpenIncidents();
  const reload = useRefreshLists();
  const { filter, change, clear, active } = useMonitorFilter();
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const stopSelecting = useCallback(() => {
    setSelecting(false);
    setPicked(new Set());
  }, []);

  const services = data?.services;
  const operable = new Set(data?.teams.filter((team) => team.canOperate).map((team) => team.id));
  const mayAdd = operable.size > 0;
  // With several teams, each has its own list under its name.
  const groups = data ? groupByProject(data) : [];
  // A group keeps all its services, which is what its menu acts on; `shown`
  // are those the filters leave.
  const lists = data
    ? data.teams
        .map((team) => ({
          team,
          groups: groups
            .filter((group) => group.project.teamId === team.id)
            .map((group) => ({ group, shown: active ? group.services.filter((service) => matches(service, group, filter)) : group.services }))
            .filter(({ shown }) => shown.length > 0)
            // A monitor of its own comes before the projects, or it would
            // read as the last one of the project above it.
            .sort((a, b) => Number(b.group.single) - Number(a.group.single)),
        }))
        .filter((entry) => entry.groups.length > 0)
    : [];
  const changeable = lists.filter(({ team }) => operable.has(team.id)).flatMap(({ groups: owned }) => owned.flatMap(({ shown }) => shown.map((service) => service.id)));
  // Only what is on screen can be changed, whatever was picked before a filter.
  const chosen = changeable.filter((id) => picked.has(id));
  const pick = (ids: string[]) =>
    setPicked((current) => {
      const next = new Set(current);
      const all = ids.every((id) => next.has(id));
      for (const id of ids) if (all) next.delete(id); else next.add(id);
      return next;
    });
  const pickerFor = (teamId: string): Picker | null => (selecting ? { picked, onPick: pick, allowed: operable.has(teamId) } : null);
  const down = services?.filter((service) => service.status === "down") ?? [];
  const reporting = services?.filter((service) => service.status === "up" || service.status === "down") ?? [];
  const paused = services?.filter((service) => service.status === "paused").length ?? 0;

  const onlyDown = filter.show === "down" && !filter.q && !filter.kind && !filter.project;

  return (
    <Page
      title="Monitors"
      body="full"
      note={
        services && services.length > 0 && (
          <>
            {reporting.length > 0 && <StatusDot state={down.length ? "down" : "up"} pulse />}
            <span className="truncate">
              {reporting.length === 0
                ? paused === services.length ? "Everything is paused" : "Waiting for the first checks"
                : down.length === 0
                  ? reporting.length === 1 ? "The monitor is up" : `All ${reporting.length} are up`
                  : `${down.length} of ${reporting.length} ${down.length === 1 ? "is" : "are"} down`}
              {paused > 0 && paused < services.length && ` · ${paused} paused`}
              <span className="max-lg:hidden">{data && now ? ` · updated ${timeAgo(data.generatedAt, now)}` : ""}</span>
            </span>
          </>
        )
      }
      actions={
        // With no monitors the button is in the middle of the page.
        mayAdd && Boolean(services?.length) && (
          // A phone has the same button in the bar above.
          <Link href={path("/new")} className={`${button.primary} ${small} max-md:hidden`}>
            <Plus />
            Add monitor
          </Link>
        )
      }
    >
      {open.length > 0 && <IncidentRows title={open.length === 1 ? "Open incident" : "Open incidents"} rows={open} now={now} />}

      {services && services.length > 1 && (
        <FilterBar
          groups={groups}
          filter={filter}
          onChange={change}
          selecting={selecting}
          onSelecting={mayAdd ? (on) => (on ? setSelecting(true) : stopSelecting()) : undefined}
        />
      )}

      {services && services.length > 0 && lists.length === 0 ? (
        <EmptyState
          drawing={onlyDown ? "monitors" : "search"}
          title={onlyDown ? "Nothing is down" : "No monitor matches"}
          action={
            <button type="button" className={button.secondary} onClick={clear}>
              Show all
            </button>
          }
        >
          {onlyDown ? "Every monitor passed its last checks. One that stops answering appears here." : "Try another name or address, or take a filter away."}
        </EmptyState>
      ) : services && services.length > 0 ? (
        <>
          <Columns />
          {lists.map(({ team, groups: owned }) => (
            <section key={team.id} aria-label={data!.teams.length > 1 ? `Monitors of ${team.name}` : "Monitors"}>
              {data!.teams.length > 1 && (
                <h2 className="truncate border-b border-border px-4 pb-2 pt-5 text-[13px] font-medium text-muted-foreground md:px-6" title={team.name}>
                  {team.name}
                </h2>
              )}
              <ul>
                {owned.map(({ group, shown }) =>
                  group.single ? (
                    <Row key={group.project.id} service={group.services[0]!} picker={pickerFor(team.id)} />
                  ) : (
                    <ProjectRows
                      key={group.project.id}
                      group={group}
                      shown={shown}
                      picker={pickerFor(team.id)}
                      canOperate={operable.has(team.id)}
                      onPause={async () => {
                        const pause = !group.project.paused;
                        try {
                          await send("PUT", `/project/${group.project.id}/paused`, { paused: pause });
                          toast.success(pause ? `${group.project.name} is paused` : `${group.project.name} is monitored again`);
                          await reload();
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
            </section>
          ))}
          <p className="px-4 pt-4 text-xs text-muted-foreground text-pretty md:px-6">
            Uptime is the share of checks that passed in the last 30 days. Response is the average of the last 24 hours.
          </p>
        </>
      ) : services ? (
        <EmptyState
          drawing="monitors"
          title={mayAdd ? "Add your first monitor" : "No monitors yet"}
          action={
            mayAdd && (
              <Link href={path("/new")} className={button.primary}>
                <Plus />
                Add monitor
              </Link>
            )
          }
        >
          {mayAdd ? "Give Avadhi an address. It is checked around the clock, and its history builds up here." : "Your teams have none yet, or you are not in a team. An admin can add you to one."}
        </EmptyState>
      ) : error ? (
        <EmptyState
          drawing="missing"
          title="The monitors could not be loaded"
          action={
            <button type="button" className={button.secondary} onClick={() => mutate()}>
              Try again
            </button>
          }
        >
          {error.message}
        </EmptyState>
      ) : (
        isLoading && (
          <>
            <div className="h-[calc(3.25rem+1px)] border-b border-border" />
            <Columns />
            {Array.from({ length: 6 }, (_, index) => (
              <RowSkeleton key={index} />
            ))}
          </>
        )
      )}

      {selecting && data && <BulkBar overview={data} ids={chosen} onDone={stopSelecting} onChanged={reload} />}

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
          await reload();
        }}
      />
    </Page>
  );
}

/** The names of the columns, over the whole list. */
const Columns = () => (
  <div className={`${GRID} hidden h-9 border-b border-border text-xs text-muted-foreground lg:grid`} aria-hidden="true">
    <span>Monitor</span>
    <span>Last 90 days</span>
    <span className="text-right">Uptime</span>
    <span className="text-right">Response</span>
  </div>
);

const ICON_BUTTON =
  "grid size-8 place-items-center rounded-lg text-muted-foreground outline-none transition-colors duration-150 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 [&_svg]:size-4";

interface Picker {
  picked: ReadonlySet<string>;
  /** Picks them all, or drops them all when they already are. */
  onPick: (ids: string[]) => void;
  /** False in a team where this person may only look. */
  allowed: boolean;
}

/** The box of a row being selected. The row itself is the button. */
function Box({ state }: { state: "on" | "some" | "off" }) {
  return (
    <span
      aria-hidden="true"
      className={`grid size-4 shrink-0 place-items-center rounded-[5px] border transition-colors duration-100 [&_svg]:size-3 [&_svg]:stroke-[3] ${
        state === "off" ? "border-foreground/25" : "border-transparent bg-brand text-white dark:text-teal-950"
      }`}
    >
      {state === "on" ? <Check /> : state === "some" ? <Minus /> : null}
    </span>
  );
}

/** A project and its services: one heading with the worst state, then a row each. */
function ProjectRows({ group, shown, picker, canOperate, onPause, onAlerts, onRename, onRemove }: { group: ProjectGroup; shown: ServiceSummary[]; picker: Picker | null; canOperate: boolean; onPause: () => void; onAlerts: () => void; onRename: () => void; onRemove: () => void }) {
  const { project, services } = group;
  const down = services.filter((service) => service.status === "down").length;
  const state = down ? "down" : services.some((service) => service.status === "up") ? "up" : "pending";
  const path = useOrgPath();
  const ids = shown.map((service) => service.id);
  const chosen = picker ? ids.filter((id) => picker.picked.has(id)).length : 0;
  return (
    <li>
      <GroupBar className="max-md:pr-2 md:pr-4">
        {picker?.allowed && (
          <button
            type="button"
            role="checkbox"
            aria-checked={chosen === 0 ? false : chosen === ids.length ? true : "mixed"}
            aria-label={`All monitors in ${project.name}`}
            onClick={() => picker.onPick(ids)}
            className="grid shrink-0 place-items-center rounded-md outline-none after:absolute after:inset-0 focus-visible:ring-2 focus-visible:ring-brand/50"
          >
            <Box state={chosen === 0 ? "off" : chosen === ids.length ? "on" : "some"} />
          </button>
        )}
        <StatusDot state={state} />
        <h3 className="min-w-0 truncate text-[13px] font-medium text-foreground" title={project.name}>
          {project.name}
        </h3>
        <p className="shrink-0 text-xs text-muted-foreground">
          {services.length} {services.length === 1 ? "monitor" : "monitors"}
          {down > 0 && <span className="text-red-600 dark:text-red-400"> · {down} down</span>}
          {project.paused && " · paused"}
        </p>
        {canOperate && !picker && (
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
      </GroupBar>
      <ul>
        {shown.map((service) => (
          <Row key={service.id} service={service} picker={picker} nested />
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

const ROW = `${GRID} w-full border-b border-border py-2.5 text-left outline-none transition-colors duration-150 hover:bg-foreground/[0.025] focus-visible:bg-foreground/[0.04]`;

/** A monitor: a link to its page, or while selecting, a box to tick. */
function Row({ service, picker, nested = false }: { service: ServiceSummary; picker: Picker | null; nested?: boolean }) {
  const path = useOrgPath();
  const on = picker?.picked.has(service.id) ?? false;
  const inside = (
      <>
        {/* Indented inside the name's own column, so the other columns stay in line. */}
        <div className={`flex min-w-0 items-start gap-2.5 ${nested && !picker ? "pl-[18px]" : ""}`}>
          {picker && (
            <span className={`mt-[3px] ${picker.allowed ? "" : "opacity-30"}`}>
              <Box state={on ? "on" : "off"} />
            </span>
          )}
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
        <p className="text-right font-mono text-sm text-foreground lg:hidden">
          {service.status === "pending" || service.status === "paused" ? <span className="font-sans text-xs text-muted-foreground">{service.status === "paused" ? "Paused" : "Pending"}</span> : formatPercent(service.uptime.d30)}
        </p>

        <UptimeBars days={service.days} size="sm" className={`col-span-2 lg:col-span-1 ${service.status === "paused" ? "opacity-50" : ""}`} />

        <p className="hidden text-right font-mono text-sm text-foreground lg:block">{formatPercent(service.uptime.d30)}</p>
        <p className="hidden text-right font-mono text-sm text-muted-foreground lg:block">{formatMs(service.avgResponseMs)}</p>
      </>
  );
  return (
    <li>
      {picker ? (
        <button
          type="button"
          role="checkbox"
          aria-checked={on}
          disabled={!picker.allowed}
          onClick={() => picker.onPick([service.id])}
          className={`${ROW} disabled:cursor-default ${on ? "bg-brand/[0.06] hover:bg-brand/[0.09]" : ""}`}
        >
          {inside}
        </button>
      ) : (
        <Link href={path(`/m/${service.id}`)} className={ROW}>
          {inside}
        </Link>
      )}
    </li>
  );
}

function RowSkeleton() {
  return (
    <div className={`${GRID} animate-pulse border-b border-border py-2.5`}>
      <div className="flex items-start gap-2.5">
        <span className="mt-[7px] size-2 rounded-full bg-foreground/10" />
        <div>
          <div className="my-[3px] h-3.5 w-28 rounded bg-foreground/10" />
          <div className="my-[2px] h-3 w-36 rounded bg-foreground/[0.07]" />
        </div>
      </div>
      <div className="h-3.5 w-12 justify-self-end rounded bg-foreground/10 lg:hidden" />
      <div className="col-span-2 h-6 rounded-[3px] bg-foreground/[0.07] lg:col-span-1" />
      <div className="hidden h-3.5 w-12 justify-self-end rounded bg-foreground/10 lg:block" />
      <div className="hidden h-3.5 w-12 justify-self-end rounded bg-foreground/[0.07] lg:block" />
    </div>
  );
}
