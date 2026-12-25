"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ApiError, api, send } from "../../lib/api";
import { BusyLabel } from "../ui/controls";
import { button } from "../ui/styles";
import { StatusDot } from "../uptime/Status";

interface View {
  service: string;
  cause: string;
  test: boolean;
  startedAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  resolvedAt: string | null;
  canStepAside: boolean;
  unavailableAt: string | null;
  page: string | null;
}

const when = new Intl.DateTimeFormat("en", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });
const at = (iso: string) => `${when.format(new Date(iso))} UTC`;

/**
 * Where an alert leads. Opening it changes nothing; the buttons do, so a mail
 * scanner that follows links cannot act for anyone. `away` puts "unavailable"
 * first, for whoever came by that button.
 */
export default function Acknowledge({ token, away }: { token: string; away: boolean }) {
  const path = `/incident/ack/${encodeURIComponent(token)}`;
  const [view, setView] = useState<View | null>(null);
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState<"acknowledge" | "unavailable" | null>(null);

  useEffect(() => {
    api<View>(path).then(setView, (error) => setProblem(error instanceof ApiError ? error.message : "This could not be loaded."));
  }, [path]);

  const act = async (action: "acknowledge" | "unavailable") => {
    setBusy(action);
    setProblem("");
    try {
      setView(await send<View>("POST", path, { action }));
    } catch (error) {
      setProblem(error instanceof ApiError ? error.message : "Something went wrong. Try again.");
    } finally {
      setBusy(null);
    }
  };

  const first = away && view?.canStepAside;
  const take = (
    <button key="take" type="button" className={`${first ? button.secondary : button.primary} !h-11 w-full`} disabled={busy !== null} onClick={() => act("acknowledge")}>
      <BusyLabel busy={busy === "acknowledge"} working="Acknowledging…">
        Acknowledge
      </BusyLabel>
    </button>
  );
  const pass = (
    <button key="pass" type="button" className={`${first ? button.primary : button.secondary} !h-11 w-full`} disabled={busy !== null} onClick={() => act("unavailable")}>
      <BusyLabel busy={busy === "unavailable"} working="Passing on…">
        I&apos;m unavailable
      </BusyLabel>
    </button>
  );

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-16 sm:px-6">
      <div className="rounded-2xl border border-border bg-surface p-6">
        {view ? (
          <>
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <StatusDot state={view.test ? "pending" : view.resolvedAt ? "up" : "down"} pulse={!view.resolvedAt && !view.test} />
              {view.test ? "Test alert, nothing is wrong" : view.resolvedAt ? "Incident over" : "Incident open"}
            </p>
            <h1 className="mt-2 text-xl font-semibold tracking-tight text-balance [overflow-wrap:anywhere]">
              {view.test ? `Test for ${view.service}` : `${view.service} ${view.resolvedAt ? "is back up" : "is down"}`}
            </h1>
            <p className="mt-1 text-sm text-muted-foreground text-pretty [overflow-wrap:anywhere]">
              Since {at(view.startedAt)}
              {view.cause ? ` · ${view.cause}` : ""}
            </p>

            <div className="mt-6">
              {view.resolvedAt ? (
                <p className="text-sm">Over since {at(view.resolvedAt)}. Nothing more to do.</p>
              ) : view.acknowledgedAt ? (
                <p className="text-sm text-pretty">
                  {view.acknowledgedBy ?? "Someone"} acknowledged it at {at(view.acknowledgedAt)}. It will not be escalated further.
                </p>
              ) : view.unavailableAt ? (
                <>
                  <p className="mb-4 text-sm text-pretty">You are left out of this incident, and the next people are told once nobody on your level is left. You can still take it.</p>
                  {take}
                </>
              ) : (
                <div className="space-y-3">{view.canStepAside ? (first ? [pass, take] : [take, pass]) : take}</div>
              )}
            </div>
            {view.page && (
              <Link href={view.page} className="mt-4 block rounded-md py-1 text-center text-sm text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50">
                View incident
              </Link>
            )}
            <p role="alert" className="mt-2 min-h-5 text-sm text-red-600 dark:text-red-400">
              {problem}
            </p>
          </>
        ) : (
          <p className="py-4 text-sm text-muted-foreground">{problem || "Loading…"}</p>
        )}
      </div>
    </main>
  );
}
