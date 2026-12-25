import { timingSafeEqual } from "node:crypto";
import { Router, type Request } from "express";
import { prismaClient } from "store/client";
import { nextAuthSessionAuth } from "../../middlewares/nextauth";
import { accessOf, type TeamAction } from "../../utils/access";
import { HttpError, handle } from "../../utils/http";
import { acknowledge, note, reportDown, reportUp, resolve, stepAside } from "../../utils/escalation";
import { alertContext, isGone, levelsOf, policyOf, resolveStep } from "../../utils/policy";

const incidentsRouter = Router();

// Only the worker reports checks. It proves itself with NOTIFY_SECRET; without
// one configured the route is open on a development machine only.
const fromWorker = (given: string) => {
  const secret = process.env.NOTIFY_SECRET || "";
  if (!secret) return process.env.NODE_ENV !== "production";
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
};

incidentsRouter.post("/report", async (req, res) => {
  try {
    if (!fromWorker(req.get("x-notify-secret") || "")) {
      res.status(401).json({ message: "Not allowed" });
      return;
    }
    const { websiteId, event, cause, statusCode, since } = req.body ?? {};
    if (typeof websiteId !== "string" || (event !== "down" && event !== "up")) {
      res.status(400).json({ message: "Needs a websiteId and an event of down or up" });
      return;
    }
    if (event === "down") await reportDown(websiteId, typeof cause === "string" ? cause : "", Number.isInteger(statusCode) ? statusCode : null, typeof since === "string" && !Number.isNaN(Date.parse(since)) ? new Date(since) : null);
    else await reportUp(websiteId);
    res.status(200).json({ message: "Recorded" });
  } catch (error) {
    console.error("Incident report error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

// The page an alert leads to. The token in the link is the only proof needed,
// so whoever was alerted can act without an account, and is known by it.
async function byToken(token: string) {
  const include = { Website: { select: alertContext } } as const;
  const recipient = await prismaClient.incidentRecipient.findUnique({ where: { token }, include: { incident: { include } } });
  if (recipient) {
    // A link ends with its reader's place in the team.
    if (recipient.email && isGone(recipient, recipient.incident)) throw new HttpError(404, "This link was for someone in the team, and you are not in it any more");
    return { incident: recipient.incident, recipient };
  }
  // Links from before everyone had their own.
  const incident = await prismaClient.incident.findUnique({ where: { ackToken: token }, include });
  if (!incident) throw new HttpError(404, "This link does not match an incident");
  return { incident, recipient: null };
}

async function publicView(token: string) {
  const { incident, recipient } = await byToken(token);
  const org = incident.Website.project?.team?.organization;
  const member = org?.members.some((entry) => entry.user.email.toLowerCase() === recipient?.email);
  return {
    service: incident.Website.name,
    cause: incident.cause,
    test: incident.test,
    level: incident.level,
    startedAt: incident.startedAt.toISOString(),
    acknowledgedAt: incident.acknowledgedAt?.toISOString() ?? null,
    acknowledgedBy: incident.acknowledgedBy,
    resolvedAt: incident.resolvedAt?.toISOString() ?? null,
    // A channel is not a person, so it cannot be unavailable.
    canStepAside: Boolean(recipient?.email),
    unavailableAt: recipient?.unavailableAt?.toISOString() ?? null,
    /** Only for someone who can open it. */
    page: member && org ? `/o/${org.slug}/incidents/${incident.id}` : null,
  };
}

incidentsRouter.get(
  "/ack/:token",
  handle((req) => publicView(req.params.token as string))
);

// A POST, so a mail scanner that only opens links cannot act for anyone.
incidentsRouter.post(
  "/ack/:token",
  handle(async (req) => {
    const token = req.params.token as string;
    const { incident, recipient } = await byToken(token);
    if (req.body?.action === "unavailable") {
      if (!recipient?.email) throw new HttpError(400, "This link belongs to a channel. Use the one in your own email.");
      await stepAside(recipient.id);
    } else {
      await acknowledge(incident.id, recipient?.name ?? "Someone with the alert", recipient?.id);
    }
    return publicView(token);
  })
);

// The rest is for the dashboard, by people of the team.
incidentsRouter.use(nextAuthSessionAuth);

const PAGE = 30;
const mine = { select: { id: true, name: true, url: true, type: true, project: { select: { name: true, team_id: true } } } } as const;

// Incidents of everything the person can see in one organization, newest first.
incidentsRouter.get(
  "/",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const org = access.org(req.query.org);
    const before = new Date(String(req.query.before ?? ""));
    const where = { Website: { project: { team_id: { in: access.teamsIn(org.id).map((team) => team.id) } } } };
    const [open, past] = await Promise.all([
      Number.isNaN(before.getTime()) ? prismaClient.incident.findMany({ where: { ...where, resolvedAt: null }, orderBy: { startedAt: "desc" }, include: { Website: mine }, take: 200 }) : [],
      prismaClient.incident.findMany({
        where: { ...where, resolvedAt: { not: null }, ...(Number.isNaN(before.getTime()) ? {} : { startedAt: { lt: before } }) },
        orderBy: { startedAt: "desc" },
        include: { Website: mine },
        take: PAGE,
      }),
    ]);
    const row = (incident: (typeof past)[number]) => ({
      id: incident.id,
      test: incident.test,
      monitor: { id: incident.Website.id, name: incident.Website.name },
      project: incident.Website.project?.name ?? null,
      cause: incident.cause,
      startedAt: incident.startedAt.toISOString(),
      acknowledgedAt: incident.acknowledgedAt?.toISOString() ?? null,
      acknowledgedBy: incident.acknowledgedBy,
      resolvedAt: incident.resolvedAt?.toISOString() ?? null,
    });
    return { open: open.map(row), past: past.map(row), more: past.length === PAGE };
  })
);

/** An incident of a team in which this person may do that. */
async function incidentFor(req: Request, action: TeamAction) {
  const access = await accessOf(req.userId!);
  const incident = await prismaClient.incident.findUnique({ where: { id: req.params.id as string }, include: { Website: { select: alertContext }, recipients: { orderBy: { toldAt: "asc" } } } });
  const team = access.team(incident?.Website.project?.team?.id, action, "Incident");
  return { access, team, incident: incident! };
}
const recipientOf = <T extends { email: string | null }>(incident: { recipients: T[] }, req: Request) => incident.recipients.find((recipient) => recipient.email === req.user.email?.toLowerCase());
const nameOf = (req: Request): string => req.user.name || req.user.email;

incidentsRouter.get(
  "/:id",
  handle(async (req) => {
    const { access, team, incident } = await incidentFor(req, "team.view");
    const events = await prismaClient.incidentEvent.findMany({ where: { incident_id: incident.id }, orderBy: { at: "asc" }, take: 500 });
    const { project, ...website } = incident.Website;
    const policy = policyOf(incident, project);
    const next = levelsOf(policy).find((level) => level.level > incident.level);
    const me = recipientOf(incident, req);
    const waiting = !incident.resolvedAt && !incident.acknowledgedAt;

    // Incidents from before there was a timeline still have a beginning and an end.
    const line = events.map((event) => ({ id: event.id, at: event.at.toISOString(), kind: event.kind, actor: event.actor, text: event.text, level: event.level }));
    const add = (kind: string, at: Date | null, actor: string | null, text: string) => {
      if (at && !line.some((event) => event.kind === kind)) line.push({ id: kind, at: at.toISOString(), kind, actor, text, level: null });
    };
    add("opened", incident.startedAt, null, incident.cause);
    add("acknowledged", incident.acknowledgedAt, incident.acknowledgedBy ?? "Someone", "");
    add("resolved", incident.resolvedAt, null, "It answered again");
    line.sort((a, b) => a.at.localeCompare(b.at));

    return {
      id: incident.id,
      test: incident.test,
      cause: incident.cause,
      statusCode: incident.status_code,
      startedAt: incident.startedAt.toISOString(),
      acknowledgedAt: incident.acknowledgedAt?.toISOString() ?? null,
      acknowledgedBy: incident.acknowledgedBy,
      resolvedAt: incident.resolvedAt?.toISOString() ?? null,
      monitor: website,
      project: project?.name ?? null,
      team: { id: team.id, name: team.name },
      canOperate: access.can(team.id, "team.operate"),
      told: incident.recipients.map((recipient) => ({ name: recipient.name, channel: recipient.channel_id !== null, at: recipient.toldAt.toISOString(), unavailable: recipient.unavailableAt !== null })),
      canStepAside: waiting && Boolean(me) && !me!.unavailableAt,
      next: waiting && next ? { at: new Date(incident.openedAt.getTime() + next.afterMinutes * 60_000).toISOString(), who: resolveStep(next, project?.team).map((target) => target.name) } : null,
      events: line,
    };
  })
);

incidentsRouter.post(
  "/:id/ack",
  handle(async (req) => {
    const { incident } = await incidentFor(req, "team.operate");
    await acknowledge(incident.id, nameOf(req), recipientOf(incident, req)?.id);
  })
);

incidentsRouter.post(
  "/:id/unavailable",
  handle(async (req) => {
    const { incident } = await incidentFor(req, "team.view");
    const me = recipientOf(incident, req);
    if (!me) throw new HttpError(400, "You were not told about this incident");
    await stepAside(me.id);
  })
);

incidentsRouter.post(
  "/:id/resolve",
  handle(async (req) => {
    const { incident } = await incidentFor(req, "team.operate");
    await resolve(incident.id, nameOf(req));
  })
);

const MAX_COMMENT = 2000;

incidentsRouter.post(
  "/:id/comments",
  handle(async (req) => {
    const { incident } = await incidentFor(req, "team.operate");
    const text = String(req.body?.text ?? "").trim();
    if (!text) throw new HttpError(400, "Write something first", "text");
    if (text.length > MAX_COMMENT) throw new HttpError(400, `Keep it under ${MAX_COMMENT} characters`, "text");
    if ((await prismaClient.incidentEvent.count({ where: { incident_id: incident.id } })) >= 500) throw new HttpError(400, "This incident has as many entries as it can hold");
    await note(incident.id, "comment", { actor: nameOf(req), text });
  }, 201)
);

export default incidentsRouter;
