"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ApiError, send } from "../../lib/api";
import type { LevelWho } from "../../lib/alerts";
import { useOrgPath } from "../../lib/org";
import Dialog from "../ui/Dialog";
import { BusyLabel } from "../ui/controls";
import { button } from "../ui/styles";
import { LevelList } from "./PolicyForm";

interface Props {
  open: boolean;
  onClose: () => void;
  monitor: { id: string; name: string };
  levels: LevelWho[];
  onSent?: () => void;
}

/** Shows who a test would reach before it is sent. */
export default function TestAlert({ open, onClose, monitor, levels, onSent }: Props) {
  const router = useRouter();
  const path = useOrgPath();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const close = () => {
    setProblem("");
    onClose();
  };

  const start = async () => {
    setBusy(true);
    setProblem("");
    try {
      const { id } = await send<{ id: string }>("POST", `/website/${monitor.id}/test-alert`);
      toast.success("Test alert sent");
      onSent?.();
      onClose();
      router.push(path(`/incidents/${id}`));
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onClose={close} title="Send a test alert" description={`It says that ${monitor.name} is down, and that it is a test. Later levels are told too if nobody acknowledges it.`}>
      <LevelList levels={levels} />
      <p className="mt-3 text-sm text-muted-foreground text-pretty">It ends by itself after 30 minutes and does not count as downtime.</p>
      <p role="alert" className="mt-2 min-h-5 text-sm text-red-600 dark:text-red-400">
        {problem}
      </p>
      <div className="mt-2 flex justify-end gap-2">
        <button type="button" className={button.ghost} onClick={close}>
          Cancel
        </button>
        <button type="button" className={button.primary} disabled={busy} onClick={start}>
          <BusyLabel busy={busy} working="Sending…">
            Send test
          </BusyLabel>
        </button>
      </div>
    </Dialog>
  );
}
