"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { toast } from "sonner";
import Dialog from "../ui/Dialog";
import { Select } from "../ui/Select";
import { button, inputClass } from "../ui/styles";
import { ApiError, send } from "../../lib/api";
import { useApi } from "../../lib/use-data";

interface Policy {
  project: string;
  custom: boolean;
  steps: { afterMinutes: number; emails: string[] }[];
}

interface Props {
  /** The project whose alerts are edited; null keeps the dialog closed. */
  projectId: string | null;
  onClose: () => void;
}

const WAITS = [5, 10, 15, 30, 45, 60, 120, 240] as const;
const MAX_LEVELS = 5;
const waitLabel = (minutes: number) => (minutes === 1 ? "1 minute" : minutes < 60 ? `${minutes} minutes` : minutes === 60 ? "1 hour" : `${minutes / 60} hours`);

/** Who is told when a service of the project goes down, level by level. */
export default function EscalationDialog({ projectId, onClose }: Props) {
  const { data, error, mutate } = useApi<Policy>(projectId ? `/project/${projectId}/escalation` : null, {
    revalidateOnFocus: false,
  });
  return (
    <Dialog
      open={projectId !== null}
      onClose={onClose}
      title={data ? `Alerts for ${data.project}` : "Alerts"}
      description="Level 1 is told the moment a service goes down. Each next level is told if nobody has acknowledged the incident by then."
    >
      {projectId && data ? (
        <Form key={`${projectId}:${JSON.stringify(data.steps)}`} projectId={projectId} policy={data} onClose={onClose} onSaved={() => mutate()} />
      ) : (
        <p className="py-6 text-sm text-muted-foreground">{error ? (error.message ?? "This could not be loaded.") : "Loading…"}</p>
      )}
    </Dialog>
  );
}

function Form({ projectId, policy, onClose, onSaved }: { projectId: string; policy: Policy; onClose: () => void; onSaved: () => void }) {
  const [steps, setSteps] = useState(() => policy.steps.map((step) => ({ afterMinutes: step.afterMinutes, emails: step.emails.join(", ") })));
  const [problem, setProblem] = useState("");
  const [saving, setSaving] = useState(false);

  const change = (index: number, patch: Partial<(typeof steps)[number]>) =>
    setSteps((list) => list.map((step, at) => (at === index ? { ...step, ...patch } : step)));

  // A new level waits longer than the one before it.
  const add = () =>
    setSteps((list) => {
      const last = list[list.length - 1]?.afterMinutes ?? 0;
      return [...list, { afterMinutes: WAITS.find((wait) => wait > last) ?? last + 60, emails: "" }];
    });

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setProblem("");
    try {
      await send("PUT", `/project/${projectId}/escalation`, {
        steps: steps.map((step) => ({ afterMinutes: step.afterMinutes, emails: step.emails.split(/[\s,;]+/).filter(Boolean) })),
      });
      toast.success("Alerts saved");
      onSaved();
      onClose();
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} noValidate>
      <ol className="space-y-3">
        {steps.map((step, index) => (
          <li key={index} className="rounded-xl border border-border p-3">
            <div className="flex h-8 items-center gap-2">
              <span className="shrink-0 whitespace-nowrap text-sm font-medium text-foreground">Level {index + 1}</span>
              {index === 0 ? (
                <span className="text-sm text-muted-foreground">Immediately</span>
              ) : (
                <>
                  <span className="text-sm text-muted-foreground">after</span>
                  <Select
                    value={String(step.afterMinutes)}
                    onChange={(value) => change(index, { afterMinutes: Number(value) })}
                    className="!h-8 w-36"
                    options={[...new Set([...WAITS, step.afterMinutes])]
                      .sort((a, b) => a - b)
                      .filter((wait) => wait > (steps[index - 1]?.afterMinutes ?? 0) || wait === step.afterMinutes)
                      .map((wait) => ({ value: String(wait), label: waitLabel(wait) }))}
                  />
                </>
              )}
              {index > 0 && index === steps.length - 1 && (
                <button
                  type="button"
                  aria-label={`Remove level ${index + 1}`}
                  title="Remove this level"
                  onClick={() => setSteps((list) => list.slice(0, -1))}
                  className="ml-auto grid size-8 place-items-center rounded-lg text-muted-foreground outline-none hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50"
                >
                  <X className="size-4" />
                </button>
              )}
            </div>
            <input
              aria-label={`Addresses for level ${index + 1}`}
              placeholder="name@example.com, another@example.com"
              value={step.emails}
              inputMode="email"
              autoCapitalize="none"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => change(index, { emails: event.target.value })}
              className={`${inputClass} mt-2`}
            />
          </li>
        ))}
      </ol>

      {steps.length < MAX_LEVELS && (
        <button type="button" onClick={add} className={`${button.ghost} mt-2 h-8 px-2.5`}>
          <Plus />
          Add a level
        </button>
      )}

      <p role="alert" className="mt-2 min-h-5 text-sm text-red-600 dark:text-red-400">
        {problem}
      </p>

      <div className="mt-2 flex justify-end gap-2">
        <button type="button" className={button.ghost} onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className={button.primary} disabled={saving || steps.some((step) => !step.emails.trim())}>
          {saving ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
