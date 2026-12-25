"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { ApiError, send } from "../../lib/api";
import type { Policy, ProjectAlerts } from "../../lib/alerts";
import { useOrgPath } from "../../lib/org";
import { useApi } from "../../lib/use-data";
import PolicyForm, { LevelList } from "../alerts/PolicyForm";
import Dialog from "../ui/Dialog";
import { BusyLabel, Segmented } from "../ui/controls";
import { button } from "../ui/styles";

interface Props {
  /** The project whose alerts are edited; null keeps the dialog closed. */
  projectId: string | null;
  onClose: () => void;
}

/** Who is told when a monitor of the project goes down. */
export default function EscalationDialog({ projectId, onClose }: Props) {
  const { data, error, mutate } = useApi<ProjectAlerts>(projectId ? `/project/${projectId}/escalation` : null, { revalidateOnFocus: false });
  return (
    <Dialog open={projectId !== null} onClose={onClose} title={data ? `Alerts for ${data.project}` : "Alerts"} description="Each next level is told if nobody has acknowledged the incident by then.">
      {/* A copy saved in this browser may be from before teams had levels. */}
      {projectId && data?.policy ? (
        <Body key={`${projectId}:${JSON.stringify(data.policy)}`} projectId={projectId} alerts={data} onClose={onClose} onSaved={() => mutate()} />
      ) : (
        <p className="py-6 text-sm text-muted-foreground">{error ? (error.message ?? "This could not be loaded.") : "Loading…"}</p>
      )}
    </Dialog>
  );
}

function Body({ projectId, alerts, onClose, onSaved }: { projectId: string; alerts: ProjectAlerts; onClose: () => void; onSaved: () => Promise<unknown> }) {
  const path = useOrgPath();
  const [own, setOwn] = useState(alerts.custom);
  const [busy, setBusy] = useState(false);

  const save = async (policy: Policy) => {
    await send("PUT", `/project/${projectId}/escalation`, policy);
    toast.success(policy.steps.length > 0 ? "Alerts saved" : `Uses the levels of ${alerts.team.name}`);
    await onSaved();
    onClose();
  };

  if (!alerts.canEdit) return <LevelList levels={alerts.levels} />;
  return (
    <>
      <Segmented
        label="Whose levels"
        value={own ? "own" : "team"}
        onChange={(next) => setOwn(next === "own")}
        options={[
          { value: "team", label: "The team's levels" },
          { value: "own", label: "Its own" },
        ]}
      />
      <div className="mt-4">
        {own ? (
          <PolicyForm policy={alerts.policy} choices={alerts} onSave={save} onCancel={onClose} />
        ) : (
          <>
            <LevelList levels={alerts.teamLevels} />
            <div className="mt-5 flex items-center justify-between gap-3">
              <Link href={path(`/settings/teams/${alerts.team.id}`)} onClick={onClose} className="rounded-md text-sm text-muted-foreground underline decoration-foreground/20 underline-offset-4 outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50">
                Edit them in settings
              </Link>
              {alerts.custom ? (
                <button
                  type="button"
                  className={button.primary}
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await save({ ...alerts.policy, steps: [] });
                    } catch (error) {
                      toast.error(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
                      setBusy(false);
                    }
                  }}
                >
                  <BusyLabel busy={busy} working="Saving…">
                    Use these
                  </BusyLabel>
                </button>
              ) : (
                <button type="button" className={button.secondary} onClick={onClose}>
                  Done
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
