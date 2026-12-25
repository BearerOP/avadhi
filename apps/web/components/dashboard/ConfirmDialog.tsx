"use client";

import { useState } from "react";
import Dialog from "../ui/Dialog";
import { button } from "../ui/styles";

interface Props {
  open: boolean;
  onClose: () => void;
  title: string;
  body: string;
  action: string;
  /** Rejects with an Error whose message is shown in the dialog. */
  onConfirm: () => Promise<void>;
}

export default function ConfirmDialog({ open, onClose, title, body, action, onConfirm }: Props) {
  return (
    <Dialog open={open} onClose={onClose} title={title} description={body}>
      <Actions onClose={onClose} action={action} onConfirm={onConfirm} />
    </Dialog>
  );
}

/** Apart from the dialog, which drops it on closing: each opening starts without the last one's error. */
function Actions({ onClose, action, onConfirm }: Pick<Props, "onClose" | "action" | "onConfirm">) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");

  return (
    <>
      <p role="alert" className="min-h-5 text-sm text-red-600 dark:text-red-400">
        {problem}
      </p>
      <div className="mt-2 flex justify-end gap-2">
        <button type="button" className={button.ghost} onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className={button.danger}
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            setProblem("");
            try {
              await onConfirm();
              onClose();
            } catch (error) {
              setProblem(error instanceof Error ? error.message : "Something went wrong. Try again.");
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Working…" : action}
        </button>
      </div>
    </>
  );
}
