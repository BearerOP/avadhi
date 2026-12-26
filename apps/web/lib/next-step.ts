import type { LevelWho } from "./alerts";
import { formatDuration } from "./format";
import type { ServiceSummary } from "./types";

const list = (names: string[]) => {
  const shown = names.length > 3 ? [...names.slice(0, 2), `${names.length - 2} more`] : names;
  return shown.length < 2 ? (shown[0] ?? "") : `${shown.slice(0, -1).join(", ")} and ${shown.at(-1)}`;
};

const reaching = (levels: LevelWho[]) => levels.filter((level) => level.who.length > 0);

/** Who is told when a monitor goes down, as a sentence. */
export function toldText(levels: LevelWho[]) {
  const [first, second, ...rest] = reaching(levels).map((level) => ({ who: list(level.who.map(({ name }) => name)), after: level.afterMinutes }));
  if (!first) return "Nobody is told yet";
  const then = second ? `, then ${second.who} after ${second.after} min` : "";
  return `Tells ${first.who} at once${then}${rest.length ? `, then ${rest.length} more ${rest.length === 1 ? "level" : "levels"}` : ""}`;
}

export type StepAction = "resume" | "resume-project" | "acknowledge" | "incident" | "open-site" | "alerts" | "test";

export interface Step {
  title: string;
  text: string;
  tone: "down" | "plain" | "hint";
  /** What to do about it. A person who may only look gets none. */
  action?: StepAction;
  second?: StepAction;
  /** A suggestion can be put away, and is remembered under this. A state can not. */
  memory?: string;
}

export interface Situation {
  service: Pick<ServiceSummary, "status" | "paused" | "confirming" | "lastError" | "type">;
  teamId: string;
  canOperate: boolean;
  now: number;
  /** Its project, where that one is paused. */
  pausedProject: { name: string; others: number } | null;
  /** Who is told; absent until it is known. */
  levels?: LevelWho[];
  /** The outage it is in; undefined until it is known. */
  open?: { startedAt: string; notified: number; acknowledgedAt: string | null; acknowledgedBy: string | null } | null;
}

/** The one thing worth doing about a monitor now, if there is any. */
export function nextStep({ service, teamId, canOperate, now, pausedProject, levels, open }: Situation): Step | null {
  if (service.paused?.by === "project") {
    const also = pausedProject?.others ? ` That also resumes ${pausedProject.others === 1 ? "the other monitor" : `the other ${pausedProject.others} monitors`} in it.` : "";
    return {
      title: pausedProject ? `${pausedProject.name} is paused` : "Its project is paused",
      text: `This monitor is not checked and alerts nobody until its project is resumed.${canOperate ? also : ""}`,
      tone: "plain",
      action: canOperate ? "resume-project" : undefined,
    };
  }
  if (service.paused)
    return {
      title: "Checks are paused",
      text: `It is not checked and alerts nobody until it is resumed.${pausedProject ? ` ${pausedProject.name} is paused too, and has to be resumed as well.` : ""}`,
      tone: "plain",
      action: canOperate ? "resume" : undefined,
    };

  const why = (service.lastError || "It does not answer").replace(/[.\s]*$/, ".");
  if (service.status === "down") {
    const site = service.type === "TCP" || service.type === "DNS" ? undefined : ("open-site" as const);
    if (!open) return { title: "It is down", text: why, tone: "down", action: open === null ? site : undefined };
    const title = now ? `Down for ${formatDuration(now - Date.parse(open.startedAt))}` : "It is down";
    if (open.acknowledgedAt) return { title, text: `${why} ${open.acknowledgedBy ?? "Someone"} is on it.`, tone: "down", action: "incident" };
    const told = open.notified === 0 ? "Nobody is told so far." : `${open.notified} ${open.notified === 1 ? "person or channel is" : "people and channels are"} told so far.`;
    if (!canOperate) return { title, text: `${why} ${told}`, tone: "down", action: "incident" };
    return { title, text: `${why} ${told} Acknowledge it to say you are on it, and nobody further is told.`, tone: "down", action: "acknowledge", second: "incident" };
  }
  if (service.confirming) return { title: "Checking again", text: `The last check failed: ${why} Nobody is told unless it keeps failing.`, tone: "plain" };

  if (!canOperate || !levels) return null;
  if (reaching(levels).length === 0) return { title: "Nobody is told when this goes down", text: "Choose who gets an alert, and when.", tone: "hint", action: "alerts" };
  return {
    title: "Check that alerts arrive",
    text: `${toldText(levels)}. A test shows whether it gets through, and does not count as downtime.`,
    tone: "hint",
    action: "test",
    memory: testedKey(teamId, levels),
  };
}

/** One test speaks for every monitor that tells the same people, until they change. */
export const testedKey = (teamId: string, levels: LevelWho[]) =>
  `avadhi:tested:${teamId}:${reaching(levels).map((level) => level.who.map(({ name }) => name).sort().join(",")).join(";")}`;
