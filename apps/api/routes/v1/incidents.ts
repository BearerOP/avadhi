import { timingSafeEqual } from "node:crypto";
import { Router } from "express";
import { prismaClient } from "store/client";
import { nextAuthSessionAuth } from "../../middlewares/nextauth";
import { accessOf } from "../../utils/access";
import { handle } from "../../utils/http";
import { acknowledge, reportDown, reportUp } from "../../utils/escalation";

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

// The page an alert email links to. The token in the link is the only proof
// needed, so whoever was alerted can acknowledge without an account. Nothing
// but the service's name and the incident's times is given out.
const byToken = (token: string) =>
  prismaClient.incident.findUnique({
    where: { ackToken: token },
    select: { startedAt: true, acknowledgedAt: true, resolvedAt: true, cause: true, level: true, Website: { select: { name: true } } },
  });

const publicView = (incident: NonNullable<Awaited<ReturnType<typeof byToken>>>) => ({
  service: incident.Website.name,
  cause: incident.cause,
  level: incident.level,
  startedAt: incident.startedAt.toISOString(),
  acknowledgedAt: incident.acknowledgedAt?.toISOString() ?? null,
  resolvedAt: incident.resolvedAt?.toISOString() ?? null,
});

incidentsRouter.get("/ack/:token", async (req, res) => {
  try {
    const incident = await byToken(req.params.token as string);
    if (!incident) {
      res.status(404).json({ message: "This link does not match an incident" });
      return;
    }
    res.status(200).json({ data: publicView(incident) });
  } catch (error) {
    console.error("Read incident error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

// A POST, so a mail scanner that only opens links cannot acknowledge.
incidentsRouter.post("/ack/:token", async (req, res) => {
  try {
    const token = req.params.token as string;
    await acknowledge({ ackToken: token });
    const incident = await byToken(token);
    if (!incident) {
      res.status(404).json({ message: "This link does not match an incident" });
      return;
    }
    res.status(200).json({ data: publicView(incident) });
  } catch (error) {
    console.error("Acknowledge incident error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

// From the dashboard, by someone of the team.
incidentsRouter.post(
  "/:id/ack",
  nextAuthSessionAuth,
  handle(async (req) => {
    const id = req.params.id as string;
    const access = await accessOf(req.userId!);
    const incident = await prismaClient.incident.findUnique({
      where: { id },
      select: { Website: { select: { project: { select: { team_id: true } } } } },
    });
    access.team(incident?.Website.project?.team_id, "team.operate", "Incident");
    await acknowledge({ id });
  })
);

export default incidentsRouter;
