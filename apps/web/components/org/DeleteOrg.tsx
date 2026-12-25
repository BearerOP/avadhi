"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ApiError, send } from "../../lib/api";
import { useOrgs } from "../../lib/org";
import Dialog from "../ui/Dialog";
import { BusyLabel, Field } from "../ui/controls";
import { button } from "../ui/styles";

/** For owners. The name has to be typed: everything in it goes for good. */
export default function DeleteOrg({ slug, name }: { slug: string; name: string }) {
  const orgs = useOrgs();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <section className="mt-10 border-t border-border pt-6">
      <h2 className="text-sm font-medium">Delete {name}</h2>
      <p className="mt-1 text-sm text-muted-foreground text-pretty">Its teams, monitors, history and status pages are removed for everyone.</p>
      <button
        type="button"
        className={`${button.danger} mt-3`}
        onClick={() => {
          setTyped("");
          setProblem("");
          setOpen(true);
        }}
      >
        Delete organization
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title={`Delete ${name}?`} description="Its monitors stop, its status pages go offline, and its history is gone. This cannot be undone.">
        <form
          noValidate
          onSubmit={async (event) => {
            event.preventDefault();
            if (busy) return;
            setBusy(true);
            setProblem("");
            try {
              await send("DELETE", `/org/${slug}`, { name: typed });
              toast.success(`${name} is deleted`);
              // The list first, or the dashboard would lead back here.
              await orgs.mutate();
              router.replace("/dashboard");
            } catch (error) {
              setProblem(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
              setBusy(false);
            }
          }}
        >
          <Field label={`Type ${name} to confirm`} value={typed} autoComplete="off" spellCheck={false} onChange={(event) => setTyped(event.target.value)} error={problem || null} />
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className={button.ghost} onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button type="submit" className={button.danger} disabled={busy || typed.trim() !== name}>
              <BusyLabel busy={busy} working="Deleting…">
                Delete
              </BusyLabel>
            </button>
          </div>
        </form>
      </Dialog>
    </section>
  );
}
