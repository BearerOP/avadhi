"use client";

import { useState } from "react";
import { toast } from "sonner";
import Dialog from "../ui/Dialog";
import { Field } from "../ui/controls";
import { button } from "../ui/styles";
import { ApiError, send } from "../../lib/api";
import { useOverview } from "../../lib/use-data";
import { inputClass } from "../ui/styles";
import { Select } from "../ui/Select";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Called after a successful save, to refresh what is on screen. */
  onSaved: () => void;
  /** Given when editing; absent when adding. */
  service?: { id: string; name: string; url: string; projectId?: string | null };
  /** When adding: the project the new service goes into. */
  projectId?: string;
}

// The choice that makes a new project instead of using one that exists.
const NEW = "";

export default function ServiceDialog({ open, onClose, onSaved, service, projectId }: Props) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={service ? "Edit monitor" : "Add a monitor"}
      description={
        service ? undefined : "Avadhi requests the address every five minutes and records whether it answered, and how fast."
      }
    >
      <ServiceForm onClose={onClose} onSaved={onSaved} service={service} projectId={projectId} />
    </Dialog>
  );
}

function ServiceForm({ onClose, onSaved, service, projectId }: Omit<Props, "open">) {
  const overview = useOverview().data;
  const teams = overview?.teams.filter((team) => team.canOperate) ?? [];
  const projects = overview?.projects.filter((entry) => teams.some((team) => team.id === entry.teamId)) ?? [];
  const [team, setTeam] = useState("");
  const teamId = team || teams[0]?.id;
  const [name, setName] = useState(service?.name ?? "");
  const [url, setUrl] = useState(service?.url ?? "");
  const [project, setProject] = useState(service?.projectId ?? projectId ?? NEW);
  const [projectName, setProjectName] = useState("");
  const [problem, setProblem] = useState<{ field?: string; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setProblem(null);
    try {
      if (service) {
        const moved = project !== NEW && project !== service.projectId;
        await send("PATCH", `/website/${service.id}`, moved ? { name, url, projectId: project } : { name, url });
      } else {
        await send("POST", "/website", project === NEW ? { name, url, projectName: projectName.trim(), teamId } : { name, url, projectId: project });
      }
      toast.success(service ? "Monitor updated" : "Monitor added. Its first check runs within five minutes.");
      onSaved();
      onClose();
    } catch (error) {
      const known = error instanceof ApiError;
      setProblem({
        field: known ? error.field : undefined,
        message: known ? error.message : "Something went wrong. Try again.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      <Field
        label="Name"
        placeholder="Marketing site"
        value={name}
        maxLength={60}
        autoFocus
        autoComplete="off"
        onChange={(event) => setName(event.target.value)}
        error={problem?.field === "name" ? problem.message : null}
      />
      <Field
        label="Address"
        placeholder="https://example.com"
        value={url}
        inputMode="url"
        autoCapitalize="none"
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => setUrl(event.target.value)}
        error={problem?.field === "url" ? problem.message : null}
        hint="A page or health endpoint that answers with a 2xx status."
        className="mt-2"
      />

      {/* A service belongs to a project: its website, its API and the rest sit together. */}
      {(projects.length > 0 || !service) && (
        <div className="mt-2">
          <label htmlFor="service-project" className="mb-1.5 block text-sm font-medium text-foreground">
            Project
          </label>
          <div className="flex gap-2">
            <Select
              id="service-project"
              value={project}
              onChange={setProject}
              className="min-w-0 flex-1"
              options={[
                ...(service ? [] : [{ value: NEW, label: "New project" }]),
                ...projects.map((entry) => ({ value: entry.id, label: entry.name })),
              ]}
            />
            {!service && project === NEW && (
              <input
                aria-label="Name of the new project"
                placeholder="Project name"
                value={projectName}
                maxLength={60}
                autoComplete="off"
                onChange={(event) => setProjectName(event.target.value)}
                className={`${inputClass} min-w-0 flex-1`}
              />
            )}
          </div>
          <p className={`mt-1.5 min-h-4 text-xs ${problem?.field === "project" ? "text-red-600 dark:text-red-400" : "text-muted-foreground"}`}>
            {problem?.field === "project"
              ? problem.message
              : !service && project === NEW
                ? "Left empty, the project takes the monitor's name."
                : "Monitors of one project are shown together."}
          </p>
        </div>
      )}

      {!service && project === NEW && teams.length > 1 && (
        <div className="mb-2 mt-2">
          <label htmlFor="service-team" className="mb-1.5 block text-sm font-medium text-foreground">
            Team
          </label>
          <Select id="service-team" value={teamId ?? ""} onChange={setTeam} options={teams.map((entry) => ({ value: entry.id, label: entry.name }))} />
        </div>
      )}

      {/* Problems that belong to no field (a limit, the network). */}
      <p role="alert" className="min-h-5 text-sm text-red-600 dark:text-red-400">
        {problem && !problem.field ? problem.message : ""}
      </p>

      <div className="mt-3 flex justify-end gap-2">
        <button type="button" className={button.ghost} onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className={button.primary} disabled={saving || !name.trim() || !url.trim()}>
          {saving ? "Saving…" : service ? "Save" : "Add monitor"}
        </button>
      </div>
    </form>
  );
}
