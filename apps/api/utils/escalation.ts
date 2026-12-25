import { randomBytes } from "node:crypto";
import type { Prisma } from "store/client";
import { prismaClient } from "store/client";
import { channelMessage, mailFor, type Notice } from "./alert-messages";
import { invalidate } from "./cache";
import { insist, postTo } from "./channels";
import { takeMail } from "./mail-limit";
import { sendMail } from "./notifier";
import { alertContext, levelsOf, policyFor, resolveStep, wholeTeam, type AlertContext, type Target } from "./policy";

// Incidents: opening, climbing the alert levels, and closing.
//
// An incident opens when enough checks in a row have failed and closes when
// enough have passed; how many is each monitor's own setting. While it is open
// and nobody has acknowledged it, it climbs its levels (utils/policy.ts).
// Everything that happens to it is written to its timeline.

/** A test nobody ended ends by itself. */
const TEST_MINUTES = 30;
/** Emails handed over at the same time. */
const AT_ONCE = 5;

const withContext = { Website: { select: alertContext }, recipients: true } satisfies Prisma.IncidentInclude;
type Incident = Prisma.IncidentGetPayload<{ include: typeof withContext }>;

export type EventKind = "opened" | "told" | "failed" | "acknowledged" | "unavailable" | "resolved" | "comment";

export const note = (incidentId: string, kind: EventKind, entry: { actor?: string | null; text?: string; level?: number } = {}) =>
  prismaClient.incidentEvent.create({ data: { incident_id: incidentId, kind, ...entry } });

// Messages go out after the answer to whoever caused them: a mail server or a
// channel that hangs holds up neither the checks nor the other incidents.
const sending = new Set<Promise<void>>();
function inBackground(work: () => Promise<void>) {
  const job: Promise<void> = work()
    .catch((error) => console.error("Sending alerts failed:", error))
    .finally(() => sending.delete(job));
  sending.add(job);
}
/** Resolves when everything that was being sent has been. */
export const allSent = async () => {
  while (sending.size > 0) await Promise.all(sending);
};

const monitorOf = (website: AlertContext): Notice["monitor"] => ({ id: website.id, name: website.name, url: website.url, project: website.project?.name ?? null });

/** News that somebody has to act on. The rest can do without the last of the day's emails. */
const URGENT: readonly Notice["kind"][] = ["down", "still", "everyone"];

/** Tells everyone at once, a few emails at a time, and returns who could not be reached. */
export async function tell(orgId: string, targets: (Target & { token?: string })[], notice: Notice): Promise<string[]> {
  const failed: string[] = [];
  const people = targets.filter((target) => target.kind === "person");
  const channels = targets.filter((target) => target.kind === "channel");
  const queue = [...people];
  const mailer = async () => {
    for (let person = queue.shift(); person; person = queue.shift()) {
      const { email, name, token, member } = person;
      if (!(await takeMail(orgId, URGENT.includes(notice.kind) && !notice.incident?.test))) {
        failed.push(`${name}: The daily limit of emails is reached`);
        continue;
      }
      const mail = mailFor(notice, { token, member });
      const problem = await insist(async () => ((await sendMail(email, mail.subject, mail.text, mail.html)) ? null : { problem: "The email could not be sent" }));
      if (problem) failed.push(`${name}: ${problem}`);
    }
  };
  await Promise.all([
    ...Array.from({ length: AT_ONCE }, mailer),
    ...channels.map(async (channel) => {
      const problem = await postTo(channel.id, channelMessage(notice, channel.token));
      if (problem) failed.push(`${channel.name}: ${problem}`);
    }),
  ]);
  return failed;
}

function noticeOf(incident: Incident, kind: Notice["kind"], more: Partial<Notice> = {}): Notice {
  return {
    kind,
    org: incident.Website.project?.team?.organization.slug ?? "",
    monitor: monitorOf(incident.Website),
    incident: { id: incident.id, startedAt: incident.startedAt, cause: incident.cause, statusCode: incident.status_code, test: incident.test },
    at: new Date(),
    ...more,
  };
}

const deliver = (incident: Incident, targets: (Target & { token?: string })[], notice: Notice) =>
  inBackground(async () => {
    const failed = await tell(incident.Website.project?.team?.organization.id ?? "", targets, notice);
    if (failed.length > 0) await note(incident.id, "failed", { text: failed.join("; ").slice(0, 1000) });
  });

const newLink = () => randomBytes(24).toString("base64url");
const sameTarget = (target: Target) => (recipient: { email: string | null; channel_id: string | null }) =>
  target.kind === "person" ? recipient.email === target.email : recipient.channel_id === target.id;

/** Gives everyone told a link of their own; someone told before keeps theirs. */
async function withLinks(incident: Incident, targets: Target[], level: number) {
  return Promise.all(
    targets.map(async (target) => {
      const key = target.kind === "person" ? { email: target.email } : { channel_id: target.id };
      const where =
        target.kind === "person"
          ? { incident_id_email: { incident_id: incident.id, email: target.email } }
          : { incident_id_channel_id: { incident_id: incident.id, channel_id: target.id } };
      const { token } = await prismaClient.incidentRecipient.upsert({
        where,
        update: { toldAt: new Date(), level },
        create: { incident_id: incident.id, ...key, name: target.name, token: newLink(), level },
        select: { token: true },
      });
      return { ...target, token };
    })
  );
}

const names = (targets: Target[]) => targets.map((target) => target.name).join(", ");

/**
 * Tells every level that is due and not yet told; with `when` set to "next",
 * the next one whether it is due or not. The level is claimed in the database
 * first, so two runs at once cannot both send the same alert.
 */
async function climb(incident: Incident, when: Date | "next") {
  const { project } = incident.Website;
  const team = project?.team;
  const policy = policyFor(project);
  const levels = levelsOf(policy);
  const away = incident.recipients.filter((recipient) => recipient.unavailableAt);
  const available = (targets: Target[]) => targets.filter((target) => !away.some(sameTarget(target)));

  let level = incident.level;
  let skip = when === "next";
  for (;;) {
    const waiting = levels.filter((entry) => entry.level > level);
    let due = when === "next" ? [] : waiting.filter((entry) => incident.startedAt.getTime() + entry.afterMinutes * 60_000 <= when.getTime());
    if (due.length === 0 && skip) due = waiting.slice(0, 1);
    if (due.length === 0) break;

    const reached = due.at(-1)!;
    const targets = available([...new Map(due.flatMap((step) => resolveStep(step, team)).map((target) => [target.kind === "person" ? target.email : target.id, target])).values()]);
    const emails = targets.flatMap((target) => (target.kind === "person" ? [target.email] : []));
    const claimed = await prismaClient.incident.updateMany({
      where: { id: incident.id, level, resolvedAt: null, acknowledgedAt: null },
      data: { level: reached.level, notified: [...new Set([...incident.notified, ...emails])] },
    });
    if (claimed.count === 0) return;

    const first = level === 0;
    level = reached.level;
    // Everyone on it is gone or unavailable: on to the next one at once.
    if (targets.length === 0) {
      skip = true;
      continue;
    }
    const count = policy.steps.length;
    const place = ((level - 1) % count) + 1;
    await note(incident.id, "told", { level, text: names(targets) });
    deliver(incident, await withLinks(incident, targets, level), noticeOf(incident, first ? "down" : "still", { level: `${place} of ${count}${reached.round > 1 ? `, round ${reached.round}` : ""}` }));
    return;
  }

  // No level is left and someone still has to be found.
  if (!skip || incident.teamToldAt) return;
  const targets = available(wholeTeam(team));
  const claimed = await prismaClient.incident.updateMany({
    where: { id: incident.id, teamToldAt: null, resolvedAt: null, acknowledgedAt: null },
    data: { teamToldAt: new Date(), notified: [...new Set([...incident.notified, ...targets.flatMap((target) => (target.kind === "person" ? [target.email] : []))])] },
  });
  if (claimed.count === 0 || targets.length === 0) return;
  await note(incident.id, "told", { level, text: `The whole team, because nobody else is available: ${names(targets)}` });
  deliver(incident, await withLinks(incident, targets, level), noticeOf(incident, incident.level === 0 ? "down" : "everyone"));
}

async function open(data: Prisma.IncidentUncheckedCreateInput, text: string, actor: string | null) {
  let created: Incident;
  try {
    created = await prismaClient.incident.create({ data, include: withContext });
  } catch (error: any) {
    // Another one was opened between the look before and this write.
    if (error?.code === "P2002") return null;
    throw error;
  }
  await prismaClient.incidentEvent.create({ data: { incident_id: created.id, kind: "opened", text, actor, at: created.startedAt } });
  const orgId = created.Website.project?.team?.organization.id;
  if (orgId) invalidate(orgId);
  await climb(created, new Date());
  return created.id;
}

/** It is down. Opens an incident unless one is open, and tells level 1. */
export async function reportDown(websiteId: string, cause: string, statusCode: number | null, since: Date | null = null) {
  // Paused while its last check was still running.
  const watched = await prismaClient.website.count({ where: { id: websiteId, pausedAt: null, OR: [{ project_id: null }, { project: { pausedAt: null } }] } });
  if (watched === 0) return null;
  const existing = await prismaClient.incident.findFirst({ where: { website_id: websiteId, resolvedAt: null, test: false }, select: { id: true } });
  if (existing) return existing.id;
  // It began with the first failed check, not with the one that made sure.
  return open({ website_id: websiteId, ...(since ? { startedAt: since } : {}), cause: cause.slice(0, 300), status_code: statusCode, ackToken: newLink() }, cause.slice(0, 300), null);
}

/** Goes the whole way a real alert goes. Null when a test is already running. */
export const startTest = (websiteId: string, actor: string) =>
  open({ website_id: websiteId, test: true, cause: `Started by ${actor}`, ackToken: newLink() }, "Test alert", actor);

/** Closes one and tells everyone who was alerted, except whoever said they are unavailable. */
async function close(incident: Incident, kind: "up" | "closed" | "test-over", text: string, actor?: string) {
  const at = new Date();
  const closed = await prismaClient.incident.updateMany({ where: { id: incident.id, resolvedAt: null }, data: { resolvedAt: at } });
  if (closed.count === 0) return false;
  await note(incident.id, "resolved", { actor, text });
  const team = incident.Website.project?.team;
  if (team) invalidate(team.organization.id);

  const away = new Set(incident.recipients.filter((recipient) => recipient.unavailableAt).map((recipient) => recipient.email));
  const members = new Set((team?.organization.members ?? []).map((member) => member.user.email.toLowerCase()));
  const people = incident.notified.filter((email) => !away.has(email)).map((email): Target => ({ kind: "person", email, name: email, member: members.has(email.toLowerCase()) }));
  const channels = toldChannels(incident);
  if (people.length + channels.length > 0) deliver(incident, [...people, ...channels], noticeOf(incident, kind, { actor, at }));
  return true;
}

const toldChannels = (incident: Incident) =>
  incident.recipients.flatMap((recipient): Target[] => (recipient.channel_id ? [{ kind: "channel", id: recipient.channel_id, name: recipient.name }] : []));

const read = (where: Prisma.IncidentWhereUniqueInput) => prismaClient.incident.findUnique({ where, include: withContext });

/** A good check: what is open is over. */
export async function reportUp(websiteId: string) {
  const incidents = await prismaClient.incident.findMany({ where: { website_id: websiteId, resolvedAt: null, test: false }, include: withContext });
  for (const incident of incidents) await close(incident, "up", "It answered again");
}

/**
 * Closed by hand. If the monitor is in fact still down, the checks have to
 * make sure of it afresh before a new incident opens.
 */
export async function resolve(id: string, actor: string) {
  const incident = await read({ id });
  if (!incident || incident.resolvedAt) return false;
  if (!incident.test) await prismaClient.website.update({ where: { id: incident.website_id }, data: { failStreak: 0, passStreak: 0, failingSince: null, nextCheckAt: new Date() }, select: { id: true } });
  return close(incident, incident.test ? "test-over" : "closed", incident.test ? "Ended the test" : "Closed by hand", actor);
}

/** Paused: what is open is closed without telling anyone, and nothing counts from before. */
export async function closeQuietly(where: Prisma.WebsiteWhereInput) {
  const now = new Date();
  const open = await prismaClient.incident.findMany({ where: { resolvedAt: null, Website: where }, select: { id: true } });
  const ids = open.map((incident) => incident.id);
  await prismaClient.$transaction([
    prismaClient.incidentEvent.createMany({ data: ids.map((id) => ({ incident_id: id, kind: "resolved", text: "The monitor was paused" })) }),
    prismaClient.incident.updateMany({ where: { id: { in: ids }, resolvedAt: null }, data: { resolvedAt: now } }),
    prismaClient.website.updateMany({ where, data: { failStreak: 0, passStreak: 0, failingSince: null, nextCheckAt: now } }),
  ]);
}

/** Raises every open, unacknowledged incident whose next level is due, and ends old tests. */
export async function escalateDue(now = new Date()) {
  const waiting = await prismaClient.incident.findMany({ where: { resolvedAt: null, acknowledgedAt: null }, include: withContext, take: 200 });
  for (const incident of waiting) {
    try {
      await climb(incident, now);
    } catch (error) {
      console.error(`Escalating incident ${incident.id} failed:`, error);
    }
  }
  const old = await prismaClient.incident.findMany({ where: { test: true, resolvedAt: null, startedAt: { lt: new Date(now.getTime() - TEST_MINUTES * 60_000) } }, include: withContext });
  for (const incident of old) await close(incident, "test-over", `Ended by itself after ${TEST_MINUTES} minutes`);
}

/** Someone is on it: no further level is told. False when there was nothing to acknowledge. */
export async function acknowledge(id: string, actor: string) {
  const result = await prismaClient.incident.updateMany({
    where: { id, resolvedAt: null, acknowledgedAt: null },
    data: { acknowledgedAt: new Date(), acknowledgedBy: actor },
  });
  if (result.count === 0) return false;
  await note(id, "acknowledged", { actor });
  const incident = await read({ id });
  if (incident) {
    const channels = toldChannels(incident);
    if (channels.length > 0) deliver(incident, channels, noticeOf(incident, "acknowledged", { actor }));
  }
  return true;
}

/**
 * Someone cannot take it. Once that is so for every person told on the current
 * level, waiting for its time is pointless: the next level is told at once.
 */
export async function stepAside(recipientId: string) {
  const marked = await prismaClient.incidentRecipient.updateMany({
    where: { id: recipientId, email: { not: null }, unavailableAt: null, incident: { resolvedAt: null, acknowledgedAt: null } },
    data: { unavailableAt: new Date() },
  });
  if (marked.count === 0) return false;
  const { incident_id, name } = await prismaClient.incidentRecipient.findUniqueOrThrow({ where: { id: recipientId } });
  await note(incident_id, "unavailable", { actor: name });
  const incident = await read({ id: incident_id });
  if (!incident || incident.resolvedAt || incident.acknowledgedAt) return true;
  const asked = incident.recipients.filter((recipient) => recipient.email);
  if (asked.every((recipient) => recipient.unavailableAt)) await climb(incident, "next");
  return true;
}
