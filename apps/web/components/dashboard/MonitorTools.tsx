"use client";

import { useEffect, useRef, useState } from "react";
import { FolderInput, Pause, Play, Search, X } from "lucide-react";
import { toast } from "sonner";
import { ApiError, send } from "../../lib/api";
import { kindOf } from "../../lib/monitor";
import { OVERLAY } from "../../lib/utils";
import type { MonitorFilter, Show } from "../../lib/monitor-filter";
import type { Overview, ProjectGroup } from "../../lib/types";
import Dialog from "../ui/Dialog";
import { Field } from "../ui/controls";
import { Select } from "../ui/Select";
import { button, inputClass } from "../ui/styles";

const count = (n: number) => `${n} ${n === 1 ? "monitor" : "monitors"}`;

interface FilterBarProps {
  groups: ProjectGroup[];
  filter: MonitorFilter;
  onChange: (next: Partial<MonitorFilter>) => void;
  selecting: boolean;
  /** Absent for someone who may not change any monitor. */
  onSelecting?: (on: boolean) => void;
}

/** Search and filters, in one row above the list. A filter with one choice is left out. */
export function FilterBar({ groups, filter, onChange, selecting, onSelecting }: FilterBarProps) {
  const input = useRef<HTMLInputElement>(null);

  // "/" goes to the search, as in most tools with a list.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || target.closest("input, textarea, select, [contenteditable]") || document.querySelector(OVERLAY)) return;
      event.preventDefault();
      input.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const services = groups.flatMap((group) => group.services);
  const kinds = [...new Set(services.map((service) => kindOf(service.type)))].sort();
  const number = (status: Show) => services.filter((service) => service.status === status).length;

  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 md:px-6" role="search" aria-label="Find monitors">
      <div className="relative min-w-0 flex-1 basis-full sm:basis-28">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 sm:left-0 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <input
          ref={input}
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          value={filter.q}
          placeholder="Search"
          aria-label="Search monitors"
          onChange={(event) => onChange({ q: event.target.value })}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            if (filter.q) onChange({ q: "" });
            else event.currentTarget.blur();
          }}
          className={`${inputClass} pl-9 pr-10 max-sm:text-base sm:h-9! sm:border-transparent! sm:pl-7! sm:focus:ring-0!`}
        />
        {filter.q && (
          <button
            type="button"
            aria-label="Clear the search"
            onClick={() => {
              onChange({ q: "" });
              input.current?.focus();
            }}
            className="absolute right-0 top-0 grid size-10 place-items-center rounded-lg text-muted-foreground outline-none hover:text-foreground sm:size-9 focus-visible:ring-2 focus-visible:ring-brand/50"
          >
            <X className="size-4" />
          </button>
        )}
      </div>
      <Select
        aria-label="State"
        compact
        className="w-auto! min-w-28 max-sm:flex-1 sm:h-9!"
        value={filter.show}
        onChange={(show) => onChange({ show })}
        options={[
          { value: "all", label: "Any state" },
          { value: "down", label: `Down (${number("down")})` },
          { value: "paused", label: `Paused (${number("paused")})` },
        ]}
      />
      {kinds.length > 1 && (
        <Select
          aria-label="Type"
          compact
          className="w-auto! min-w-28 max-sm:flex-1 sm:h-9!"
          value={filter.kind}
          onChange={(kind) => onChange({ kind })}
          options={[{ value: "", label: "Any type" }, ...kinds.map((kind) => ({ value: kind, label: kind }))]}
        />
      )}
      {groups.length > 1 && (
        <Select
          aria-label="Project"
          compact
          className="w-auto! min-w-32 max-w-48 max-sm:max-w-none max-sm:flex-1 sm:h-9!"
          value={filter.project}
          onChange={(project) => onChange({ project })}
          options={[{ value: "", label: "Any project" }, ...groups.map(({ project }) => ({ value: project.id, label: project.name }))]}
        />
      )}
      {onSelecting && (
        <button type="button" className={`${button.ghost} h-10 px-3 sm:h-9`} aria-pressed={selecting} onClick={() => onSelecting(!selecting)}>
          {/* Both words share one cell, so the row does not move. */}
          <span className="grid">
            <span className={`col-start-1 row-start-1 ${selecting ? "invisible" : ""}`}>Select</span>
            <span className={`col-start-1 row-start-1 ${selecting ? "" : "invisible"}`}>Done</span>
          </span>
        </button>
      )}
    </div>
  );
}

interface BulkBarProps {
  overview: Overview;
  ids: string[];
  /** Drops the selection, once it was used or on Escape. */
  onDone: () => void;
  onChanged: () => Promise<unknown>;
}

/** What to do with the chosen monitors. It floats at the foot of the screen, in reach of a thumb. */
export function BulkBar({ overview, ids, onDone, onChanged }: BulkBarProps) {
  const [busy, setBusy] = useState(false);
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    if (moving) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !(event.target as HTMLElement).closest("input, [popover]")) onDone();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [moving, onDone]);

  const pause = async (on: boolean) => {
    setBusy(true);
    try {
      const { held } = await send<{ held: number }>("POST", "/website/bulk", { ids, action: on ? "pause" : "resume" });
      if (on) toast.success(`${count(ids.length)} paused`);
      else if (held > 0) toast.warning(`${count(held)} ${held === 1 ? "stays" : "stay"} paused with ${held === 1 ? "its" : "their"} project. Resume the project to check ${held === 1 ? "it" : "them"} again.`);
      else toast.success(`${count(ids.length)} resumed`);
      await onChanged();
      onDone();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const none = ids.length === 0;
  return (
    <>
      <div className="pointer-events-none sticky bottom-20 z-20 mt-auto flex justify-center pt-4 pb-[env(safe-area-inset-bottom)] md:bottom-6">
        <div
          role="toolbar"
          aria-label="Selected monitors"
          className="av-rise pointer-events-auto flex max-w-full items-center gap-1 rounded-2xl border border-border bg-surface p-1.5 shadow-xl shadow-black/10 dark:shadow-black/50"
        >
          <p className="whitespace-nowrap px-2.5 text-sm tabular-nums text-muted-foreground" aria-live="polite">
            <span className="font-medium text-foreground">{ids.length}</span> selected
          </p>
          <button type="button" className={`${button.ghost} px-3`} disabled={none || busy} onClick={() => pause(true)}>
            <Pause className="max-sm:hidden" />
            Pause
          </button>
          <button type="button" className={`${button.ghost} px-3`} disabled={none || busy} onClick={() => pause(false)}>
            <Play className="max-sm:hidden" />
            Resume
          </button>
          <button type="button" className={`${button.ghost} px-3`} disabled={none || busy} onClick={() => setMoving(true)}>
            <FolderInput className="max-sm:hidden" />
            Move
          </button>
        </div>
      </div>
      <Dialog open={moving} onClose={() => setMoving(false)} title={`Move ${count(ids.length)}`}>
        {moving && (
          <MoveForm
            overview={overview}
            ids={ids}
            onClose={() => setMoving(false)}
            onMoved={async () => {
              await onChanged();
              setMoving(false);
              onDone();
            }}
          />
        )}
      </Dialog>
    </>
  );
}

const NEW = "new";

function MoveForm({ overview, ids, onClose, onMoved }: { overview: Overview; ids: string[]; onClose: () => void; onMoved: () => Promise<void> }) {
  const operable = new Map(overview.teams.filter((team) => team.canOperate).map((team) => [team.id, team.name]));
  const projects = overview.projects.filter((project) => project.teamId && operable.has(project.teamId));
  // Where all of them already are is not a place to move them to.
  const from = new Set(overview.services.filter((service) => ids.includes(service.id)).map((service) => service.projectId));
  const options = projects
    .filter((project) => !(from.size === 1 && from.has(project.id)))
    .map((project) => ({ value: project.id, label: project.name, hint: operable.size > 1 ? operable.get(project.teamId!) : undefined }));
  const [target, setTarget] = useState(options[0]?.value ?? NEW);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);

  const teamOf = (projectId: string | null) => overview.projects.find((project) => project.id === projectId)?.teamId;
  const to = overview.projects.find((project) => project.id === target);
  const leavesTeam = to && [...from].some((id) => teamOf(id) !== to.teamId);

  return (
    <form
      noValidate
      onSubmit={async (event) => {
        event.preventDefault();
        if (saving) return;
        setSaving(true);
        setProblem("");
        try {
          await send("POST", "/website/bulk", { ids, action: "move", ...(target === NEW ? { projectName: name } : { projectId: target }) });
          toast.success(`${count(ids.length)} moved to ${target === NEW ? name.trim() : to?.name}`);
          await onMoved();
        } catch (error) {
          setProblem(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
          setSaving(false);
        }
      }}
    >
      <p className="mb-1.5 text-sm font-medium">Project</p>
      <Select aria-label="Project" value={target} onChange={setTarget} options={[...options, { value: NEW, label: "New project" }]} />
      {target === NEW && (
        <Field className="mt-4" label="Name of the new project" value={name} maxLength={60} autoComplete="off" onChange={(event) => setName(event.target.value)} />
      )}
      <p role={problem ? "alert" : undefined} className={`mt-2 min-h-5 text-pretty text-sm ${problem ? "text-red-600 dark:text-red-400" : "text-muted-foreground"}`}>
        {problem || (leavesTeam ? "It belongs to another team, so they leave their current status pages and use that team's alerts." : "")}
      </p>
      <div className="mt-3 flex justify-end gap-2">
        <button type="button" className={button.ghost} onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className={button.primary} disabled={saving || (target === NEW && !name.trim())}>
          Move
        </button>
      </div>
    </form>
  );
}
