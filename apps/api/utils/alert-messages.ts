import type { ChannelMessage } from "./channels";
import { mailHtml, mailText, type MailContent } from "./mail-layout";

// What alerts say, by email and in channels.

/** Where links in messages point: the web app, not this API. */
export const webOrigin = () => {
  if (process.env.WEB_URL) return process.env.WEB_URL.replace(/\/+$/, "");
  try {
    if (process.env.MAIL_RELAY_URL) return new URL(process.env.MAIL_RELAY_URL).origin;
  } catch {
    // Falls through to the public address.
  }
  return "https://avadhi.bearerop.in";
};

export interface Notice {
  /** `down` first, `still` for every later level, `everyone` when nobody on the levels can take it. The first message of all is always `down`. */
  kind: "down" | "still" | "everyone" | "acknowledged" | "up" | "closed" | "test-over" | "certificate";
  org: string;
  monitor: { id: string; name: string; url: string; project: string | null };
  incident?: { id: string; startedAt: Date; cause: string; statusCode: number | null; test: boolean };
  at: Date;
  /** Who acknowledged or closed it. */
  actor?: string;
  /** Such as "2 of 3". */
  level?: string;
  certExpiresAt?: Date;
}

const utc = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "UTC" });
export const atUtc = (date: Date) => `${utc.format(date)} UTC`;

export function lasting(from: Date, to: Date): string {
  const minutes = Math.max(1, Math.round((to.getTime() - from.getTime()) / 60_000));
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours < 24) return `${hours} h${rest ? ` ${rest} min` : ""}`;
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

const sentence = (text: string) => (/[.!?]$/.test(text) ? text : `${text}.`);

function words({ kind, monitor, incident, at, actor, certExpiresAt }: Notice): { state: NonNullable<MailContent["state"]>; subject: string; title: string; lines: string[]; asks: boolean } {
  const { name } = monitor;
  const cause = sentence(incident?.cause || "It did not answer");
  const length = incident ? lasting(incident.startedAt, at) : "";
  const say = (label: string, tone: "down" | "up" | "warn" | "neutral", subject: string, title: string, lines: string[], asks = false) => ({
    state: { label: incident?.test ? "Test alert" : label, tone: incident?.test ? ("neutral" as const) : tone },
    subject: `${incident?.test ? "Test: " : ""}${subject}`,
    title: `${incident?.test && kind !== "test-over" ? "Test: " : ""}${title}`,
    lines: incident?.test && kind !== "test-over" ? ["This is a test. Nothing is wrong.", ...lines] : lines,
    asks,
  });

  switch (kind) {
    case "down":
      return say("Down", "down", `Down: ${name}`, `${name} is down`, [cause], true);
    case "still":
      return say("Still down", "down", `Still down: ${name}`, `${name} is still down`, [cause, `Nobody has acknowledged this after ${length}, so you are told now.`], true);
    case "everyone":
      return say("Still down", "down", `Needs someone: ${name}`, `${name} needs someone`, [cause, "Nobody on the alert levels is available. Can you take it?"], true);
    case "acknowledged":
      return say("Acknowledged", "warn", `Acknowledged: ${name}`, `${actor} is on it`, [`${name} is still down. It will not be escalated further.`]);
    case "up":
      return say("Back up", "up", `Back up: ${name}`, `${name} is back up`, [`It was down for ${length}.`]);
    case "closed":
      return say("Closed", "up", `Closed: ${name}`, `${actor} closed the incident`, [`The incident of ${name} was open for ${length}.`]);
    case "test-over":
      return say("Test alert", "neutral", `${name}, test is over`, "The test is over", [`${actor ? `${actor} ended it` : "It ended"} after ${length}.`]);
    case "certificate": {
      const days = Math.max(0, Math.floor((certExpiresAt!.getTime() - at.getTime()) / 86_400_000));
      const left = days === 0 ? "in less than a day" : days === 1 ? "in 1 day" : `in ${days} days`;
      return say("Certificate", "warn", `Certificate of ${name} expires ${left}`, `The certificate of ${name} expires ${left}`, ["Renew it before then, or browsers will refuse to open the site."]);
    }
  }
}

const addressOf = (url: string) => url.replace(/^https?:\/\//, "");
export const incidentUrl = (org: string, id: string) => `${webOrigin()}/o/${org}/incidents/${id}`;
export const ackUrl = (token: string) => `${webOrigin()}/ack/${token}`;

/** An email. `token` is the reader's own link; members can also open the dashboard. */
export function mailFor(notice: Notice, reader: { token?: string; member: boolean }) {
  const { monitor, incident, level, certExpiresAt, org } = notice;
  const { state, subject, title, lines, asks } = words(notice);
  const view = incident ? { label: "View incident", url: incidentUrl(org, incident.id) } : { label: "View monitor", url: `${webOrigin()}/o/${org}/m/${monitor.id}` };
  const content: MailContent = {
    preview: lines[0] ?? title,
    state,
    title,
    lines,
    facts: [
      ["Address", addressOf(monitor.url)],
      ...(monitor.project && monitor.project !== monitor.name ? [["Project", monitor.project] as [string, string]] : []),
      ...(incident ? [["Began", atUtc(incident.startedAt)] as [string, string]] : []),
      ...(certExpiresAt ? [["Expires", atUtc(certExpiresAt)] as [string, string]] : []),
      ...(asks && level ? [["Level", level] as [string, string]] : []),
    ],
    buttons: [
      ...(asks && reader.token ? [{ label: "Acknowledge", url: ackUrl(reader.token) }] : []),
      ...(reader.member ? [{ ...view, kind: asks ? ("secondary" as const) : ("primary" as const) }] : []),
      ...(asks && reader.token ? [{ label: "I'm unavailable", url: `${ackUrl(reader.token)}?away=1`, kind: "secondary" as const }] : []),
    ],
    footnote: asks ? "Acknowledge to tell the others you are on it. If you are unavailable, the next people are told at once." : undefined,
  };
  return { subject, text: mailText(content), html: mailHtml(content) };
}

const EVENTS: Record<Notice["kind"], string> = {
  down: "incident.opened",
  still: "incident.escalated",
  everyone: "incident.escalated",
  acknowledged: "incident.acknowledged",
  up: "incident.resolved",
  closed: "incident.resolved",
  "test-over": "incident.resolved",
  certificate: "certificate.expiring",
};

export function channelMessage(notice: Notice, token?: string): ChannelMessage {
  const { monitor, incident, level, at, actor, certExpiresAt, org } = notice;
  const { state, title, lines, asks } = words(notice);
  return {
    tone: state.tone,
    title,
    lines: [...lines, addressOf(monitor.url)],
    links: [
      ...(asks && token ? [{ label: "Acknowledge", url: ackUrl(token) }] : []),
      incident ? { label: "View incident", url: incidentUrl(org, incident.id) } : { label: "View monitor", url: `${webOrigin()}/o/${org}/m/${monitor.id}` },
    ],
    event: {
      event: EVENTS[notice.kind],
      at: at.toISOString(),
      test: incident?.test ?? false,
      monitor: { id: monitor.id, name: monitor.name, url: monitor.url, project: monitor.project },
      ...(incident ? { incident: { id: incident.id, startedAt: incident.startedAt.toISOString(), cause: incident.cause, statusCode: incident.statusCode, url: incidentUrl(org, incident.id) } } : {}),
      ...(level ? { level } : {}),
      ...(actor ? { actor } : {}),
      ...(certExpiresAt ? { certificate: { expiresAt: certExpiresAt.toISOString() } } : {}),
    },
  };
}
