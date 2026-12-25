"use client";

import { useEffect, useState } from "react";
import { ApiError, api, send } from "../../lib/api";
import { button } from "../ui/styles";
import { StatusDot } from "../uptime/Status";

interface View {
  service: string;
  cause: string;
  level: number;
  startedAt: string;
  acknowledgedAt: string | null;
  resolvedAt: string | null;
}

const when = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });

/**
 * Where an alert email leads. Opening it changes nothing; the button does,
 * so a mail scanner that follows links cannot acknowledge for anyone.
 */
export default function Acknowledge({ token }: { token: string }) {
  const path = `/incident/ack/${encodeURIComponent(token)}`;
  const [view, setView] = useState<View | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<View>(path).then(setView, (error) => setProblem(error instanceof ApiError ? error.message : "This could not be loaded."));
  }, [path]);

  const acknowledge = async () => {
    setBusy(true);
    setProblem("");
    try {
      setView(await send<View>("POST", path));
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-16 sm:px-6">
      <div className="rounded-2xl border border-border bg-surface p-6">
        {view ? (
          <>
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <StatusDot state={view.resolvedAt ? "up" : "down"} pulse={!view.resolvedAt} />
              {view.resolvedAt ? "Incident over" : "Incident open"}
            </p>
            <h1 className="mt-2 text-xl font-semibold tracking-tight">
              {view.service} {view.resolvedAt ? "is back up" : "is down"}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Since {when.format(new Date(view.startedAt))} UTC{view.cause ? ` · ${view.cause}` : ""}
            </p>

            <div className="mt-6 min-h-10">
              {view.resolvedAt ? (
                <p className="text-sm text-foreground">It answered again at {when.format(new Date(view.resolvedAt))} UTC. Nothing more to do.</p>
              ) : view.acknowledgedAt ? (
                <p className="text-sm text-foreground">
                  Acknowledged at {when.format(new Date(view.acknowledgedAt))} UTC. It will not be escalated further; everyone alerted is told when it recovers.
                </p>
              ) : (
                <button type="button" className={`${button.primary} h-10 w-full`} disabled={busy} onClick={acknowledge}>
                  {busy ? "Acknowledging…" : "Acknowledge"}
                </button>
              )}
            </div>
          </>
        ) : (
          <p className="py-4 text-sm text-muted-foreground">{problem || "Loading…"}</p>
        )}
        {view && (
          <p role="alert" className="mt-2 min-h-5 text-sm text-red-600 dark:text-red-400">
            {problem}
          </p>
        )}
      </div>
    </main>
  );
}
