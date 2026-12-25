"use client";

import { useState } from "react";
import { toast } from "sonner";
import Dialog from "../ui/Dialog";
import { Field } from "../ui/controls";
import { button } from "../ui/styles";
import { ApiError, send } from "../../lib/api";

interface Props {
  open: boolean;
  onClose: () => void;
  /** Called after a successful save, to refresh what is on screen. */
  onSaved: () => void;
  /** Given when editing; absent when adding. */
  service?: { id: string; name: string; url: string };
}

export default function ServiceDialog({ open, onClose, onSaved, service }: Props) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={service ? "Edit service" : "Add a service"}
      description={
        service ? undefined : "Avadhi requests the address every five minutes and records whether it answered, and how fast."
      }
    >
      <ServiceForm onClose={onClose} onSaved={onSaved} service={service} />
    </Dialog>
  );
}

function ServiceForm({ onClose, onSaved, service }: Omit<Props, "open">) {
  const [name, setName] = useState(service?.name ?? "");
  const [url, setUrl] = useState(service?.url ?? "");
  const [problem, setProblem] = useState<{ field?: string; message: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setProblem(null);
    try {
      if (service) await send("PATCH", `/website/${service.id}`, { name, url });
      else await send("POST", "/website", { name, url });
      toast.success(service ? "Service updated" : "Service added. Its first check runs within five minutes.");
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

      {/* Problems that belong to no field (a limit, the network). */}
      <p role="alert" className="min-h-5 text-sm text-red-600 dark:text-red-400">
        {problem && !problem.field ? problem.message : ""}
      </p>

      <div className="mt-3 flex justify-end gap-2">
        <button type="button" className={button.ghost} onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className={button.primary} disabled={saving || !name.trim() || !url.trim()}>
          {saving ? "Saving…" : service ? "Save" : "Add service"}
        </button>
      </div>
    </form>
  );
}
