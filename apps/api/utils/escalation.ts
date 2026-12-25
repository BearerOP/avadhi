import { randomBytes } from "node:crypto";
import { Prisma, prismaClient } from "store/client";
import { channelMessage, mailFor, type Notice } from "./alert-messages";
import { invalidate } from "./cache";
import { insist, postTo } from "./channels";
import { returnMail, takeMail } from "./mail-limit";
import { sendMail } from "./notifier";
import { alertContext, canSee, isGone, levelsOf, managers, policyOf, policyToKeep, resolveStep, wholeTeam, type AlertContext, type Target, type TeamContext } from "./policy";

// Incidents: opening, climbing the alert levels, and closing.
//
// An incident opens when enough checks in a row have failed and closes when
// enough have passed; how many is each monitor's own setting. While it is open
// and nobody has acknowledged it, it climbs its levels (utils/policy.ts).
// Everything that happens to it is written to its timeline.
//
// What comes next is worked out by nextMove() from what is stored, and from
// nothing else. So it does not matter who asks, how often or in which order:
// the run of every minute finds whatever a crash or a race left undone.
//
// Telling someone means writing it on their row (IncidentRecipient.pending) in
// the same transaction as what it is about. It is sent from there: at once, and
// again by escalateDue() until it arrived, so a restart loses nothing.

/** A test nobody ended ends by itself. */
const TEST_MINUTES = 30;
/** Emails, and posts to channels, handed over at the same time for one organization. */
const AT_ONCE = 5;
const MINUTE_MS = 60_000;
/** Whoever sends a message has it to themselves for this long: more than all of insist()'s attempts take. */
const LEASE_MS = 3 * MINUTE_MS;
/** Minutes until the next try, after each one that failed. The last goes on. */
const RETRY_AFTER = [1, 2, 5, 10, 15];
/** Incidents read at a time. */
const PAGE = 100;

const withContext = { Website: { select: alertContext }, recipients: true } satisfies Prisma.IncidentInclude;
type Incident = Prisma.IncidentGetPayload<{ include: typeof withContext }>;
type Tx = Prisma.TransactionClient;

const read = (where: Prisma.IncidentWhereUniqueInput, tx: Tx = prismaClient) => tx.incident.findUnique({ where, include: withContext });

/** Works on an incident while nobody else changes it or tells anyone about it. */
const locked = <T>(id: string, work: (tx: Tx, incident: Incident) => Promise<T>) =>
  prismaClient.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Incident" WHERE "id" = ${id} FOR UPDATE`;
    const incident = await read({ id }, tx);
    return incident && work(tx, incident);
  });

/** Monitors that rest, by themselves or with their project. */
const PAUSED: Prisma.WebsiteWhereInput = { OR: [{ pausedAt: { not: null } }, { project: { pausedAt: { not: null } } }] };
/** Nobody hears of a monitor that rests, unless somebody tries out its alerts. */
const rests = ({ test, Website }: Incident) => !test && Boolean(Website.pausedAt ?? Website.project?.pausedAt);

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
export const senderOf = (team: TeamContext | null | undefined): Notice["sender"] => (team ? { org: team.organization.name, team: team.name, teamId: team.id } : null);

/** News that somebody has to act on. The rest can do without the last of the day's emails, and is given up after a few tries. */
const URGENT: readonly Notice["kind"][] = ["down", "still", "everyone"];

/** Works through a list, a few at a time. */
async function each<T>(items: T[], work: (item: T) => Promise<void>) {
  const queue = [...items];
  const worker = async () => {
    for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item);
  };
  await Promise.all(Array.from({ length: Math.min(AT_ONCE, queue.length) }, worker));
}

/** Tells one person or channel. Null when it worked, else why it did not. */
async function tellOne(orgId: string, target: Target & { token?: string }, notice: Notice): Promise<string | null> {
  if (target.kind === "channel") return postTo(target.id, channelMessage(notice, target.token));
  if (!(await takeMail(orgId, URGENT.includes(notice.kind) && !notice.incident?.test))) return "The daily limit of emails is reached";
  const mail = mailFor(notice, target);
  const problem = await insist(async () => ((await sendMail(target.email, mail.subject, mail.text, mail.html)) ? null : { problem: "The email could not be sent" }));
  if (problem) await returnMail(orgId);
  return problem;
}

/** Tells everyone at once, a few emails at a time, and returns who could not be reached. */
export async function tell(orgId: string, targets: Target[], notice: Notice): Promise<string[]> {
  const failed: string[] = [];
  const work = async (target: Target) => {
    const problem = await tellOne(orgId, target, notice);
    if (problem) failed.push(`${target.name}: ${problem}`);
  };
  // A slow mail server does not hold up the channels.
  await Promise.all([each(targets.filter((target) => target.kind === "person"), work), each(targets.filter((target) => target.kind === "channel"), work)]);
  return failed;
}

function noticeOf(incident: Incident, { kind, level, actor, at }: News): Notice {
  return {
    kind,
    org: incident.Website.project?.team?.organization.slug ?? "",
    sender: senderOf(incident.Website.project?.team),
    monitor: monitorOf(incident.Website),
    incident: { id: incident.id, startedAt: incident.startedAt, cause: incident.cause, statusCode: incident.status_code, test: incident.test },
    // What is still going on is told as of now, however long it took to get through.
    at: URGENT.includes(kind) ? new Date() : new Date(at),
    level,
    actor,
  };
}

/** What a row of someone told still has to say. */
type News = {
  kind: Notice["kind"];
  at: string;
  level?: string;
  actor?: string;
  /** Only for whoever gets the alert that is on its way to them right now. */
  held?: true;
};
const NOTHING = { pending: Prisma.DbNull, sendAt: null, tries: 0 };

type Row = { email: string | null; channel_id: string | null };
/** How `Incident.notified` names someone who got a message: the address, or the channel's id. */
const keyOf = (row: Row) => row.email ?? row.channel_id!;
const heard = (tx: Tx, incidentId: string, key: string) =>
  tx.incident.updateMany({ where: { id: incidentId, OR: [{ notified: { equals: null } }, { NOT: { notified: { has: key } } }] }, data: { notified: { push: key } } });
/** Everyone who got a message. Incidents from before the levels were kept did not note their channels. */
const reachedOf = (incident: Pick<Incident, "notified" | "policy">, rows: (Row & { sendAt: Date | null })[]) =>
  new Set([...incident.notified, ...(incident.policy === null ? rows.filter((row) => !row.sendAt).map(keyOf) : [])]);

type Due = { id: string; incident_id: string; channel_id: string | null; sendAt: Date | null };
const due = { id: true, incident_id: true, channel_id: true, sendAt: true } as const;

/** Sends what one row has to say, unless another run took it first. Null when there is nothing to report, else why it failed. */
async function send(row: Due, contextOf: (id: string) => Promise<Incident | null>, clock: () => number): Promise<{ first: boolean; urgent: boolean; text: string } | null> {
  const lease = new Date(clock() + LEASE_MS);
  const [mine] = await prismaClient.incidentRecipient.updateManyAndReturn({ where: { id: row.id, sendAt: row.sendAt }, data: { sendAt: lease } });
  const incident = mine && (await contextOf(mine.incident_id));
  if (!mine || !incident) return null;
  const still = { id: mine.id, sendAt: lease };
  const news = mine.pending as unknown as News;
  const key = keyOf(mine);
  const { project } = incident.Website;
  const urgent = URGENT.includes(news.kind);
  // The next run closes it.
  if (urgent && rests(incident)) return null;
  const member = project?.team ? canSee(project.team).some((entry) => entry.user.email.toLowerCase() === mine.email) : false;
  const gone = isGone(mine, incident);
  const knows = async () => (await prismaClient.incident.count({ where: { id: incident.id, notified: { has: key } } })) > 0;
  // Nobody hears that it is over who never heard of it, and only channels are
  // told that someone is on it.
  if (gone || (news.held && ((mine.email && news.kind === "acknowledged") || !(await knows())))) {
    // Should they come back, they still have to be told.
    if (gone && urgent && !mine.unavailableAt && !(await knows())) await prismaClient.incidentRecipient.deleteMany({ where: still });
    else await prismaClient.incidentRecipient.updateMany({ where: still, data: NOTHING });
    return gone ? { first: false, urgent, text: "" } : null;
  }

  const target: Target = mine.email ? { kind: "person", email: mine.email, name: mine.name, member } : { kind: "channel", id: mine.channel_id!, name: mine.name };
  const problem = await tellOne(project?.team?.organization.id ?? "", { ...target, token: mine.token }, noticeOf(incident, news));
  if (!problem) {
    const [, sent] = await prismaClient.$transaction([heard(prismaClient, incident.id, key), prismaClient.incidentRecipient.updateMany({ where: still, data: NOTHING })]);
    if (sent.count > 0) return null;
    // It ended while this was on its way: now they have to hear that too.
    const [next] = await prismaClient.incidentRecipient.updateManyAndReturn({ where: { id: mine.id, pending: { path: ["held"], equals: true } }, data: { sendAt: new Date(clock()) }, select: due });
    return next ? send(next, contextOf, clock) : null;
  }

  const tries = mine.tries + 1;
  const wait = RETRY_AFTER[Math.min(tries, RETRY_AFTER.length) - 1]!;
  const again = urgent || tries < RETRY_AFTER.length ? { tries, sendAt: new Date(clock() + wait * MINUTE_MS) } : NOTHING;
  const kept = await prismaClient.incidentRecipient.updateMany({ where: still, data: again });
  return kept.count > 0 ? { first: tries === 1, urgent, text: `${mine.name}: ${problem}` } : null;
}

/** Sends these rows, then notes who could not be reached and passes on what reached nobody. */
async function sendAll(rows: Due[], now: Date) {
  const late = now.getTime() - Date.now();
  const clock = () => Date.now() + late;
  const contexts = new Map<string, Promise<Incident | null>>();
  const contextOf = (id: string) => {
    if (!contexts.has(id)) contexts.set(id, read({ id }));
    return contexts.get(id)!;
  };
  const left = new Map<string, number>();
  for (const row of rows) left.set(row.incident_id, (left.get(row.incident_id) ?? 0) + 1);
  const failed = new Map<string, { first: boolean; urgent: boolean; text: string }[]>();

  const work = async (row: Due) => {
    const id = row.incident_id;
    try {
      const failure = await send(row, contextOf, clock);
      if (failure) failed.set(id, [...(failed.get(id) ?? []), failure]);
    } catch (error) {
      // Its lease runs out and it is tried again.
      console.error(`Sending an alert of incident ${id} failed:`, error);
    }
    left.set(id, left.get(id)! - 1);
    const failures = failed.get(id);
    if (left.get(id)! > 0 || !failures) return;
    try {
      // Once for each message, not for each try.
      const text = failures.filter((failure) => failure.first).map((failure) => failure.text).join("; ").slice(0, 1000);
      if (text) await note(id, "failed", { text });
      if (failures.some((failure) => failure.urgent)) await climb(id, new Date(clock()));
    } catch (error) {
      console.error(`Passing on incident ${id} failed:`, error);
    }
  };
  // A slow mail server does not hold up the channels.
  await Promise.all([each(rows.filter((row) => !row.channel_id), work), each(rows.filter((row) => row.channel_id), work)]);
}

/** Sends what an incident has to say now, without waiting for the next run. */
const deliver = (incidentId: string, now = new Date()) =>
  inBackground(async () => sendAll(await prismaClient.incidentRecipient.findMany({ where: { incident_id: incidentId, sendAt: { lte: now } }, select: due }), now));

/** Organizations whose waiting messages are being sent. */
const busy = new Set<string>();

/** Sends everything that waits. Each organization has its own line, so none waits for another's. */
async function deliverDue(now: Date) {
  const rows = await prismaClient.incidentRecipient.findMany({
    where: { sendAt: { lte: now } },
    orderBy: { sendAt: "asc" },
    select: { ...due, incident: { select: { Website: { select: { project: { select: { team: { select: { org_id: true } } } } } } } } },
  });
  const lines = new Map<string, Due[]>();
  for (const { incident, ...row } of rows) {
    const orgId = incident.Website.project?.team?.org_id ?? "";
    lines.set(orgId, [...(lines.get(orgId) ?? []), row]);
  }
  for (const [orgId, line] of lines) {
    if (busy.has(orgId)) continue;
    busy.add(orgId);
    inBackground(() => sendAll(line, now).finally(() => busy.delete(orgId)));
  }
}

const newLink = () => randomBytes(24).toString("base64url");
const sameTarget = (target: Target) => (recipient: { email: string | null; channel_id: string | null }) =>
  target.kind === "person" ? recipient.email === target.email : recipient.channel_id === target.id;

/**
 * Writes on everyone's row what they are to be told. Someone new gets a row
 * with a link of their own; someone told before keeps theirs. `tx` holds the
 * incident's row, so no two runs write these at once. An alert (it has a
 * level) that is on its way already is not sent a second time.
 */
async function tellLater(tx: Tx, incidentId: string, targets: Target[], news: News, now: Date, level?: number) {
  const rows = await tx.incidentRecipient.findMany({ where: { incident_id: incidentId }, select: { id: true, email: true, channel_id: true, sendAt: true, tries: true } });
  const told = level === undefined ? {} : { toldAt: now, level };
  const data = { pending: news, sendAt: now, tries: 0, ...told };
  const meant = rows.filter((row) => targets.some((target) => sameTarget(target)(row)));
  const underWay = meant.filter((row) => level !== undefined && row.tries === 0 && row.sendAt && row.sendAt > now);
  await tx.incidentRecipient.updateMany({ where: { id: { in: underWay.map((row) => row.id) } }, data: told });
  await tx.incidentRecipient.updateMany({ where: { id: { in: meant.filter((row) => !underWay.includes(row)).map((row) => row.id) } }, data });
  await tx.incidentRecipient.createMany({
    data: targets
      .filter((target) => !rows.some(sameTarget(target)))
      .map((target) => ({ ...data, incident_id: incidentId, name: target.name, token: newLink(), ...(target.kind === "person" ? { email: target.email } : { channel_id: target.id }) })),
  });
}

/**
 * It was acknowledged or is over: alerts that still wait are no longer true and
 * are dropped, and whoever got one is told the news. send() leaves out who is gone.
 */
async function tellNews(tx: Tx, incidentId: string, news: News, now: Date, channelsOnly = false) {
  // An alert is taken for sending either before this, and seen, or not at all.
  await tx.$queryRaw`SELECT "id" FROM "IncidentRecipient" WHERE "incident_id" = ${incidentId} ORDER BY "id" FOR UPDATE`;
  const incident = (await read({ id: incidentId }, tx))!;
  const { recipients } = incident;
  const reached = reachedOf(incident, recipients);
  const there = recipients.filter((row) => !row.unavailableAt);
  const wanted = there.filter((row) => row.channel_id || !channelsOnly);
  // An alert may be on its way at this moment: the news follows once it arrived.
  // One that only waits for its next try looks the same, and its news is dropped.
  // People are marked too when only channels are told: it may be over before
  // the alert arrives.
  const onItsWay = there.filter((row) => !reached.has(keyOf(row)) && row.sendAt && row.sendAt > now);
  await tx.incidentRecipient.updateMany({ where: { incident_id: incidentId, sendAt: { not: null } }, data: NOTHING });
  await tx.incidentRecipient.updateMany({ where: { id: { in: onItsWay.map((row) => row.id) } }, data: { pending: { ...news, held: true }, sendAt: new Date(now.getTime() + LEASE_MS), tries: 0 } });

  const targets = wanted
    .filter((row) => reached.has(keyOf(row)))
    .map((row): Target => (row.email ? { kind: "person", email: row.email, name: row.name, member: false } : { kind: "channel", id: row.channel_id!, name: row.name }));
  // Addresses told before everyone had a row of their own.
  const older = channelsOnly ? [] : incident.notified.filter((key) => key.includes("@") && !recipients.some((row) => row.email === key));
  await tellLater(tx, incidentId, [...targets, ...older.map((email): Target => ({ kind: "person", email, name: email, member: false }))], news, now);
}

const names = (targets: Target[]) => targets.map((target) => target.name).join(", ");

const NOBODY_LEFT = "Nobody is left to tell: everyone in the team, and the organization's owners and admins, are unavailable";

/** Has not heard of it and is tried again, cannot take it, or is not there any more. */
const isOut = (row: Incident["recipients"][number], incident: Incident) => row.unavailableAt !== null || (row.sendAt !== null && row.tries > 0) || isGone(row, incident);

/** Nobody told on the newest level can take it, so waiting for the next one's time is pointless. */
function levelIsOut(incident: Incident) {
  const { recipients } = incident;
  const out = (row: Incident["recipients"][number]) => isOut(row, incident);
  const here = recipients.filter((row) => row.level === incident.level);
  // An incident from before everyone told had a row does not say who was.
  if (here.length === 0 && incident.policy === null) return false;
  if (here.every(out)) return true;
  // Once somebody said no, a channel that heard of it does not count. Silence on
  // an earlier level does not either, unless this one is only channels.
  const people = recipients.filter((row) => row.email);
  const asked = here.some((row) => row.email) ? people.filter((row) => row.level === incident.level) : people;
  const toldAt = Math.max(...here.map((row) => row.toldAt.getTime()));
  return asked.every(out) && asked.some((row) => row.unavailableAt && row.unavailableAt.getTime() >= toldAt);
}

interface Move {
  /** The level it is on after this. */
  level: number;
  targets: Target[];
  /** For the timeline. */
  text: string;
  /** For the message. */
  place?: string;
  toTeam?: true;
}

/**
 * What has to happen now, if anything: the levels whose time has come, or the
 * next one of this round when the newest is out. After the last one of a round
 * it is the whole team, and when nobody in it can take it either, whoever runs
 * the organization. The next round keeps its time: it is the same people again.
 */
function nextMove(incident: Incident, now: Date): Move | null {
  if (incident.resolvedAt || incident.acknowledgedAt || rests(incident)) return null;
  const { recipients, teamToldAt } = incident;
  const team = incident.Website.project?.team;
  const policy = policyOf(incident, incident.Website.project);
  const count = policy.steps.length;
  const levels = levelsOf(policy);
  const available = (targets: Target[]) => targets.filter((target) => !recipients.some((row) => row.unavailableAt && sameTarget(target)(row)));

  let level = incident.level;
  let due = levels.filter((entry) => entry.level > level && incident.openedAt.getTime() + entry.afterMinutes * MINUTE_MS <= now.getTime());
  if (due.length === 0 && !levelIsOut(incident)) return null;
  for (;;) {
    if (due.length > 0) {
      const { round } = due.at(-1)!;
      level = due.at(-1)!.level;
      const targets = available([...new Map(due.flatMap((step) => resolveStep(step, team)).map((target) => [target.kind === "person" ? target.email : target.id, target])).values()]);
      if (targets.length > 0) return { level, targets, text: names(targets), place: `${((level - 1) % count) + 1} of ${count}${round > 1 ? `, round ${round}` : ""}` };
    }
    // Everyone on it is out: on to the next one of this round at once.
    if (level > 0 && level % count === 0) break;
    due = levels.slice(level, level + 1);
    if (due.length === 0) break;
  }

  // Whoever is being tried already stays so, and is nobody to wait for.
  const canTake = (target: Target) => !recipients.some((row) => sameTarget(target)(row) && isOut(row, incident));
  const inTeam = wholeTeam(team).filter(canTake);
  const people = inTeam.length > 0 ? inTeam : managers(team).filter(canTake);
  // Once each: they may still answer.
  const targets = people.filter((target) => !(teamToldAt && recipients.some((row) => sameTarget(target)(row) && row.toldAt >= teamToldAt)));
  if (targets.length > 0) {
    const who = inTeam.length > 0 ? "The whole team, because nobody else is available" : "The organization's owners and admins, because nobody in the team is available";
    return { level, targets, text: `${who}: ${names(targets)}`, toTeam: true };
  }
  if (available([...wholeTeam(team), ...managers(team)]).length === 0) return { level, targets, text: NOBODY_LEFT };
  return level === incident.level ? null : { level, targets, text: "" };
}

/** Does what has to happen now. The incident is held meanwhile, so two runs at once cannot both send the same alert. */
async function climb(id: string, now: Date) {
  const told = await locked(id, async (tx, incident) => {
    const move = nextMove(incident, now);
    if (!move) return false;
    const { level, targets, text, place, toTeam } = move;
    await tx.incident.update({ where: { id }, data: { level, ...(toTeam ? { teamToldAt: incident.teamToldAt ?? now } : {}) }, select: { id: true } });
    if (targets.length === 0) {
      const said = text === "" || (await tx.incidentEvent.count({ where: { incident_id: id, kind: "failed", text } })) > 0;
      if (!said) await tx.incidentEvent.create({ data: { incident_id: id, kind: "failed", text } });
      return false;
    }
    // Whoever is first to hear of it hears that it is down, whichever level they are on.
    const known = incident.recipients.some((row) => row.unavailableAt) || reachedOf(incident, incident.recipients).size > 0;
    await tx.incidentEvent.create({ data: { incident_id: id, kind: "told", level, text } });
    await tellLater(tx, id, targets, { kind: !known ? "down" : toTeam ? "everyone" : "still", level: place, at: now.toISOString() }, now, level);
    return true;
  });
  if (told) deliver(id, now);
}

async function open(data: Prisma.IncidentUncheckedCreateInput, text: string, actor: string | null) {
  const now = new Date();
  const { project } = await prismaClient.website.findUniqueOrThrow({ where: { id: data.website_id }, select: alertContext });
  let created: Incident;
  try {
    created = await prismaClient.incident.create({ data: { ...data, openedAt: now, notified: [], policy: policyToKeep(project) as unknown as Prisma.InputJsonValue }, include: withContext });
  } catch (error: any) {
    // Another one was opened between the look before and this write.
    if (error?.code === "P2002") return null;
    throw error;
  }
  await prismaClient.incidentEvent.create({ data: { incident_id: created.id, kind: "opened", text, actor, at: created.startedAt } });
  const orgId = created.Website.project?.team?.organization.id;
  if (orgId) invalidate(orgId);
  await climb(created.id, now);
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
  const now = new Date();
  const closed = await prismaClient.$transaction(async (tx) => {
    const { count } = await tx.incident.updateMany({ where: { id: incident.id, resolvedAt: null }, data: { resolvedAt: now } });
    if (count === 0) return false;
    await tx.incidentEvent.create({ data: { incident_id: incident.id, kind: "resolved", actor, text } });
    await tellNews(tx, incident.id, { kind, actor, at: now.toISOString() }, now);
    return true;
  });
  if (!closed) return false;
  const team = incident.Website.project?.team;
  if (team) invalidate(team.organization.id);
  deliver(incident.id, now);
  return true;
}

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
export async function closeQuietly(where: Prisma.WebsiteWhereInput, which: Prisma.IncidentWhereInput = {}) {
  const now = new Date();
  await prismaClient.$transaction(async (tx) => {
    const closed = await tx.incident.updateManyAndReturn({ where: { ...which, resolvedAt: null, Website: where }, data: { resolvedAt: now }, select: { id: true } });
    const ids = closed.map((incident) => incident.id);
    await tx.incidentEvent.createMany({ data: ids.map((id) => ({ incident_id: id, kind: "resolved", text: "The monitor was paused" })) });
    // Nor is anyone told what was still waiting.
    await tx.incidentRecipient.updateMany({ where: { incident_id: { in: ids }, sendAt: { not: null } }, data: NOTHING });
    await tx.website.updateMany({ where, data: { failStreak: 0, passStreak: 0, failingSince: null, nextCheckAt: now } });
  });
}

/** Closes what is open of monitors that rest: moved into a paused project, or paused while it was being opened. */
async function closeResting() {
  const open = await prismaClient.incident.findMany({ where: { resolvedAt: null, test: false, Website: PAUSED }, select: { website_id: true } });
  if (open.length > 0) await closeQuietly({ id: { in: open.map((incident) => incident.website_id) }, ...PAUSED }, { test: false });
}

/** Raises every open, unacknowledged incident that has to go on, ends old tests, and sends what still waits. */
export async function escalateDue(now = new Date()) {
  await closeResting().catch((error) => console.error("Closing incidents of paused monitors failed:", error));
  for (let last = ""; ; ) {
    const page = await prismaClient.incident.findMany({ where: { id: { gt: last }, resolvedAt: null, acknowledgedAt: null }, include: withContext, orderBy: { id: "asc" }, take: PAGE });
    for (const incident of page) {
      if (nextMove(incident, now)) await climb(incident.id, now).catch((error) => console.error(`Escalating incident ${incident.id} failed:`, error));
    }
    if (page.length < PAGE) break;
    last = page.at(-1)!.id;
  }
  const old = await prismaClient.incident.findMany({ where: { test: true, resolvedAt: null, startedAt: { lt: new Date(now.getTime() - TEST_MINUTES * MINUTE_MS) } }, include: withContext });
  for (const incident of old) await close(incident, "test-over", `Ended by itself after ${TEST_MINUTES} minutes`).catch((error) => console.error(`Ending test ${incident.id} failed:`, error));
  await deliverDue(now);
}

/**
 * Someone is on it: no further level is told. `recipientId` is who, when they
 * were told about it. False when there was nothing to acknowledge.
 */
export async function acknowledge(id: string, actor: string, recipientId?: string) {
  const now = new Date();
  const done = await prismaClient.$transaction(async (tx) => {
    const { count } = await tx.incident.updateMany({ where: { id, resolvedAt: null, acknowledgedAt: null }, data: { acknowledgedAt: now, acknowledgedBy: actor } });
    if (count === 0) return false;
    await tx.incidentEvent.create({ data: { incident_id: id, kind: "acknowledged", actor } });
    if (recipientId) {
      // They took it after all, and know of it: they hear when it is over.
      const row = await tx.incidentRecipient.update({ where: { id: recipientId }, data: { unavailableAt: null } });
      await heard(tx, id, keyOf(row));
    }
    await tellNews(tx, id, { kind: "acknowledged", actor, at: now.toISOString() }, now, true);
    return true;
  });
  if (done) deliver(id, now);
  return done;
}

/**
 * Someone cannot take it. Once that is so for every person told on the current
 * level, waiting for its time is pointless: the next level is told at once.
 */
export async function stepAside(recipientId: string) {
  const { incident_id: id } = await prismaClient.incidentRecipient.findUniqueOrThrow({ where: { id: recipientId }, select: { incident_id: true } });
  const marked = await locked(id, async (tx, incident) => {
    const row = incident.recipients.find((entry) => entry.id === recipientId);
    if (!row?.email || row.unavailableAt || incident.resolvedAt || incident.acknowledgedAt) return false;
    await tx.incidentRecipient.update({ where: { id: row.id }, data: { unavailableAt: new Date(), ...NOTHING } });
    await tx.incidentEvent.create({ data: { incident_id: id, kind: "unavailable", actor: row.name } });
    return true;
  });
  if (marked) await climb(id, new Date());
  return Boolean(marked);
}
