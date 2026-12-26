"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Bell, ChevronDown, Download, ExternalLink, Pause, Play, RefreshCw, Send, Settings, ShieldAlert, Trash2, X } from "lucide-react";
import type { ServiceSummary } from "../../lib/types";
import { hostOf, timeAgo } from "../../lib/format";
import { everyText, isHttp, kindOf } from "../../lib/monitor";
import type { Step, StepAction } from "../../lib/next-step";
import { StatusDot } from "../uptime/Status";
import Menu, { type MenuItem } from "../ui/Menu";
import { button, small } from "../ui/styles";

/** What can be done to a monitor. What this person may not do, or what does not apply, is absent. */
export interface MonitorActions {
  alerts?: () => void;
  test?: () => void;
  /** There is nobody to test it on, or that is not known yet. It then waits in its place. */
  untestable?: boolean;
  pause?: () => void;
  resume?: () => void;
  resumeProject?: () => void;
  acknowledge?: () => void;
  /** The page of its settings. */
  configure?: string;
  /** To the list of its incidents. */
  incidents: () => void;
  /** The page of the outage it is in. */
  incident?: string;
  refresh: () => void;
  download?: () => void;
  remove?: () => void;
}

interface Props {
  service: ServiceSummary;
  now: number;
  step: Step | null;
  actions: MonitorActions;
  /** While a change is on its way. */
  busy: boolean;
}

const STATE = {
  up: { word: "Up", tone: "text-brand-strong" },
  down: { word: "Down", tone: "text-red-600 dark:text-red-400" },
  paused: { word: "Paused", tone: "text-foreground" },
  pending: { word: "Waiting for its first check", tone: "text-foreground" },
} as const;

/** The top of a monitor's page: what it is and how it is, what can be done, and what to do next. */
export default function MonitorHead({ service, now, step, actions, busy }: Props) {
  const name = useRef<HTMLParagraphElement>(null);
  const { word, tone } = service.confirming ? { word: "Checking again", tone: "text-foreground" } : STATE[service.status];
  const since = service.paused && now ? ` ${service.paused.by === "project" ? "with its project, " : ""}${timeAgo(service.paused.since, now)}` : "";
  return (
    <>
      <div className="flex items-start gap-4">
        <span className="grid h-9 w-4 shrink-0 place-items-center">
          <StatusDot state={service.status} pulse className="scale-150" />
        </span>
        <div className="min-w-0">
          <p ref={name} tabIndex={-1} className="break-words text-2xl/9 font-semibold tracking-tight text-foreground outline-none">{service.name}</p>
          {/* A dot ends a line where the line has to break, and never begins one. */}
          <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-sm text-muted-foreground">
            <span>
              <span className={`font-medium ${tone}`}>{word}</span>
              {since} ·
            </span>
            {isHttp(service.type) ? (
              <a
                href={service.url}
                target="_blank"
                rel="noreferrer"
                title={service.url}
                className="inline-flex min-w-0 max-w-full items-center gap-1 rounded-md outline-none transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50"
              >
                <span className="truncate">{hostOf(service.url)}</span>
                <ExternalLink className="size-3.5 shrink-0" />
              </a>
            ) : (
              <span className="min-w-0 truncate">{hostOf(service.url)}</span>
            )}
            <span aria-hidden="true">·</span>
            <span>
              {kindOf(service.type)}
              {!service.paused && `, checked ${everyText(service.intervalSeconds)}`}
              {!service.paused && now && service.lastCheckedAt ? `, last ${timeAgo(service.lastCheckedAt, now)}` : ""}
            </span>
          </p>
        </div>
      </div>
      <ActionRow service={service} actions={actions} busy={busy} />
      <NextStep service={service} step={step} actions={actions} busy={busy} name={name} />
    </>
  );
}

// In a row they are quiet words. On a phone they are tiles, for the thumb.
const ITEM =
  "relative inline-flex h-9 items-center gap-2 rounded-xl px-3 text-sm font-medium text-muted-foreground outline-none transition-[background-color,color,scale] duration-150 after:absolute after:-inset-y-1 after:inset-x-0 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 active:scale-[0.97] motion-reduce:active:scale-100 aria-disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0 max-md:h-16 max-md:flex-col max-md:justify-center max-md:gap-1.5 max-md:bg-foreground/[0.04] max-md:px-1 max-md:text-xs max-md:text-foreground/75 max-md:[&_svg]:size-5";

/** Every action by its name. They keep their places, whatever the state is. */
function ActionRow({ service, actions, busy }: Pick<Props, "service" | "actions" | "busy">) {
  const more: MenuItem[] = [
    { label: "Refresh", hint: "Load the newest results", icon: <RefreshCw />, onSelect: actions.refresh },
    ...(actions.download ? [{ label: "Download checks", hint: "The latest ones, as a CSV file", icon: <Download />, onSelect: actions.download }] : []),
    ...(actions.remove ? [{ label: "Delete monitor", hint: "Removes its history too", icon: <Trash2 />, danger: true, separated: true, onSelect: actions.remove }] : []),
  ];
  const resume = actions.resume ?? actions.resumeProject;
  // Not `disabled`: that would drop the focus from the button just pressed.
  const guarded = (run: () => void) => ({ "aria-disabled": busy, onClick: busy ? undefined : run });
  return (
    <div role="group" aria-label="Actions" className="mt-5 grid grid-cols-3 gap-2 md:-ml-3 md:flex md:flex-wrap md:gap-x-1.5 md:gap-y-1">
      {actions.alerts && (
        <button type="button" className={ITEM} onClick={actions.alerts}>
          <Bell />
          Alerts
        </button>
      )}
      {actions.test && (
        <button type="button" className={ITEM} aria-disabled={actions.untestable} onClick={actions.untestable ? undefined : actions.test}>
          <Send />
          Send test alert
        </button>
      )}
      <button type="button" className={ITEM} onClick={actions.incidents}>
        <ShieldAlert />
        <span>
          Incidents
          {service.incidents30d > 0 && (
            <span title="In the last 30 days">
              {" "}
              <span className="ml-0.5 font-mono text-xs tabular-nums">{service.incidents30d}</span>
              <span className="sr-only"> in the last 30 days</span>
            </span>
          )}
        </span>
      </button>
      {resume ? (
        <button type="button" className={ITEM} {...guarded(resume)}>
          <Play />
          {actions.resume ? "Resume" : "Resume project"}
        </button>
      ) : (
        actions.pause && (
          <button type="button" className={ITEM} {...guarded(actions.pause)}>
            <Pause />
            Pause
          </button>
        )
      )}
      {actions.configure && (
        <Link href={actions.configure} className={ITEM}>
          <Settings />
          Configure
        </Link>
      )}
      <Menu label="More actions" align="end" className={ITEM} items={more}>
        <ChevronDown className="md:order-last" />
        More
      </Menu>
    </div>
  );
}

const TONE: Record<Step["tone"], string> = {
  down: "border-red-500/30 bg-red-500/[0.06]",
  plain: "border-border bg-surface",
  hint: "border-brand/25 bg-brand/[0.06]",
};

function NextStep({ service, step, actions, busy, name }: Pick<Props, "service" | "step" | "actions" | "busy"> & { name: React.RefObject<HTMLElement | null> }) {
  const still = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const pressed = useRef(false);
  const memory = step?.memory;
  const [away, putAway] = useAway(memory);
  const shown = away ? null : step;

  // Whoever pressed a button here that then went away goes on from the name.
  const keepFocus = () => {
    const at = document.activeElement;
    if (pressed.current && (!at || at === document.body || box.current?.contains(at))) name.current?.focus({ preventScroll: true });
    pressed.current = false;
  };
  const kind = shown && `${shown.title}${shown.action}`;
  useEffect(() => {
    if (kind && pressed.current && document.activeElement === document.body) name.current?.focus({ preventScroll: true });
  }, [kind, name]);

  const act = (action: StepAction | undefined, className: string) => {
    if (!action) return null;
    const look = `${className} ${small}`;
    const press = (run: (() => void) | undefined, label: React.ReactNode) =>
      run && (
        <button type="button" aria-disabled={busy} onClick={busy ? undefined : run} className={`${look} aria-disabled:opacity-60`}>
          {label}
        </button>
      );
    switch (action) {
      case "resume":
        return press(actions.resume, <><Play />Resume</>);
      case "resume-project":
        return press(actions.resumeProject, <><Play />Resume project</>);
      case "acknowledge":
        return press(actions.acknowledge, "Acknowledge");
      case "alerts":
        return press(actions.alerts, <><Bell />Set up alerts</>);
      case "test":
        return press(actions.test, <><Send />Send test alert</>);
      case "incident":
        return actions.incident ? <Link href={actions.incident} className={look}>View incident</Link> : null;
      case "open-site":
        return (
          <a href={service.url} target="_blank" rel="noreferrer" className={look}>
            <ExternalLink />
            Open the site
          </a>
        );
    }
  };

  return (
    // It may be known only after the page is there, so it opens its own room.
    <AnimatePresence initial={false} onExitComplete={keepFocus}>
      {shown && (
        <motion.div
          key="step"
          ref={box}
          onClickCapture={() => (pressed.current = true)}
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: still ? 0 : 0.25, ease: [0.22, 1, 0.36, 1] }}
          className="overflow-clip"
        >
          <div className={`mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border px-4 py-3 text-sm ${TONE[shown.tone]}`}>
            <div className="min-w-0 flex-1 basis-72">
              <p className="font-medium text-foreground">{shown.title}</p>
              <p className="mt-0.5 text-pretty break-words text-foreground/75">{shown.text}</p>
            </div>
            {(shown.action || memory) && (
              <div className="flex shrink-0 items-center gap-2 max-md:w-full max-md:[&>:first-child]:flex-1">
                {act(shown.action, shown.action === "incident" || shown.action === "open-site" ? button.secondary : button.primary)}
                {act(shown.second, `${button.ghost} text-foreground/80!`)}
                {memory && (
                  <button
                    type="button"
                    aria-label="Hide this suggestion"
                    title="Hide this suggestion"
                    onClick={putAway}
                    className="relative grid size-8 shrink-0 place-items-center rounded-lg text-muted-foreground outline-none transition-colors after:absolute after:-inset-1 hover:bg-foreground/[0.06] hover:text-foreground focus-visible:ring-2 focus-visible:ring-brand/50 [&_svg]:size-4"
                  >
                    <X />
                  </button>
                )}
              </div>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const REMEMBERED = "avadhi:step-remembered";

/** Remembers on this device that a suggestion was followed or put away. */
export function rememberStep(memory: string) {
  try {
    window.localStorage.setItem(memory, "1");
  } catch {
    // It is suggested again on the next visit.
  }
  window.dispatchEvent(new CustomEvent(REMEMBERED, { detail: memory }));
}

/** Whether a suggestion was put away. Until that is known it counts as such, so it never flashes up. */
function useAway(memory: string | undefined) {
  const [known, setKnown] = useState<{ memory: string; away: boolean } | null>(null);
  useEffect(() => {
    if (!memory) return;
    let away = false;
    try {
      away = window.localStorage.getItem(memory) !== null;
    } catch {
      // Nothing is remembered here.
    }
    setKnown({ memory, away });
    const hear = (event: Event) => (event as CustomEvent<string>).detail === memory && setKnown({ memory, away: true });
    window.addEventListener(REMEMBERED, hear);
    return () => window.removeEventListener(REMEMBERED, hear);
  }, [memory]);
  const away = memory !== undefined && (known?.memory !== memory || known.away);
  const putAway = () => memory && rememberStep(memory);
  return [away, putAway] as const;
}
