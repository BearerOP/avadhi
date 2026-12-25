import { randomBytes } from "node:crypto";
import type { Prisma } from "store/client";
import { prismaClient } from "store/client";
import { sendMail } from "./notifier";
import { escapeHtml } from "./mail-layout";
import { generateDowntimeAlertHTML } from "./email-templates";

// Incidents and who is told about them.
//
// An incident opens when enough checks in a row have failed and closes when
// enough have passed; how many is each monitor's own setting. While it is open and nobody has acknowledged it, it climbs
// its project's escalation levels: each level names some addresses and how
// many minutes after the start they are told. Acknowledging stops the climb;
// recovery is told to everyone who was alerted.

export const MAX_STEPS = 5;
export const MAX_ADDRESSES = 5;
export const MAX_WAIT_MINUTES = 24 * 60;

export interface Step {
  position: number;
  afterMinutes: number;
  emails: string[];
}

/** Where links in emails point: the web app, not this API. */
export const webOrigin = () => {
  if (process.env.WEB_URL) return process.env.WEB_URL.replace(/\/+$/, "");
  try {
    if (process.env.MAIL_RELAY_URL) return new URL(process.env.MAIL_RELAY_URL).origin;
  } catch {
    // Falls through to the public address.
  }
  return "https://avadhi.bearerop.in";
};


/** A project's levels in order; with none saved, its team at once. */
export function effectiveSteps(saved: Step[], fallback: string[]): Step[] {
  const steps = [...saved].sort((a, b) => a.position - b.position).filter((step) => step.emails.length > 0);
  if (steps.length > 0) return steps;
  return fallback.length > 0 ? [{ position: 1, afterMinutes: 0, emails: fallback }] : [];
}

/** What is read of a service to know who hears about it. */
export const alertContext = {
  id: true,
  name: true,
  url: true,
  project: {
    select: {
      name: true,
      escalation: true,
      team: {
        select: {
          members: { where: { role: { in: ["LEAD", "RESPONDER"] } }, orderBy: { createdAt: "asc" }, select: { user: { select: { email: true } } } },
          organization: { select: { members: { where: { role: "OWNER" }, select: { user: { select: { email: true } } } } } },
        },
      },
    },
  },
} satisfies Prisma.WebsiteSelect;

const MAX_DEFAULT = 20;
type Reached = { user: { email: string } }[];

/** The team's leads and responders, or the organization's owners when it has none. */
export function defaultRecipients(team: { members: Reached; organization: { members: Reached } } | null | undefined): string[] {
  const people = team?.members.length ? team.members : (team?.organization.members ?? []);
  return people.map((member) => member.user.email).slice(0, MAX_DEFAULT);
}

const withContext = { Website: { select: alertContext } } satisfies Prisma.IncidentInclude;

/** Someone left the organization: their address leaves its alert levels too. */
export async function dropAddress(orgId: string, email: string) {
  const affected = await prismaClient.project.findMany({
    where: { team: { org_id: orgId }, escalation: { some: { emails: { has: email.toLowerCase() } } } },
    select: { id: true, escalation: { orderBy: { position: "asc" } } },
  });
  for (const project of affected) {
    const steps = project.escalation
      .map((step) => ({ afterMinutes: step.afterMinutes, emails: step.emails.filter((entry) => entry !== email.toLowerCase()) }))
      .filter((step) => step.emails.length > 0)
      // Whoever is first now is told at once.
      .map((step, index) => ({ project_id: project.id, position: index + 1, ...step, afterMinutes: index === 0 ? 0 : step.afterMinutes }));
    await prismaClient.$transaction([
      prismaClient.escalationStep.deleteMany({ where: { project_id: project.id } }),
      prismaClient.escalationStep.createMany({ data: steps }),
    ]);
  }
}

type OpenIncident = NonNullable<Awaited<ReturnType<typeof findOpen>>>;

const findOpen = (id: string) => prismaClient.incident.findUnique({ where: { id }, include: withContext });

/**
 * Tells every level that is due and not yet told. The level is claimed in the
 * database first, so two runs at once cannot both send the same alert.
 */
async function escalate(incident: OpenIncident, now: Date) {
  if (incident.resolvedAt || incident.acknowledgedAt) return;
  const steps = effectiveSteps(incident.Website.project?.escalation ?? [], defaultRecipients(incident.Website.project?.team));
  const due = steps.filter(
    (step) => step.position > incident.level && incident.startedAt.getTime() + step.afterMinutes * 60_000 <= now.getTime()
  );
  if (due.length === 0) return;

  const level = Math.max(...due.map((step) => step.position));
  const recipients = [...new Set(due.flatMap((step) => step.emails))];
  const claimed = await prismaClient.incident.updateMany({
    where: { id: incident.id, level: incident.level, resolvedAt: null, acknowledgedAt: null },
    data: { level, notified: [...new Set([...incident.notified, ...recipients])] },
  });
  if (claimed.count === 0) return;

  const { name, url } = incident.Website;
  const minutes = Math.max(0, Math.round((now.getTime() - incident.startedAt.getTime()) / 60_000));
  const first = incident.level === 0;
  const subject = first ? `${name} - Downtime Alert` : `Escalated to level ${level}: ${name} is still down`;
  const more = steps.some((step) => step.position > level);
  const notes = first
    ? `Acknowledge this incident to tell the others you are on it${more ? " and to stop it from being escalated" : ""}.`
    : `Nobody has acknowledged this incident ${minutes} minutes after it began, so it has been escalated to level ${level}. Acknowledge it to stop further escalation.`;
  const ackUrl = `${webOrigin()}/ack/${incident.ackToken}`;
  // The template inserts these as they are, and names are the owner's own text.
  const html = generateDowntimeAlertHTML({
    service_name: escapeHtml(name),
    detected_at: incident.startedAt.toISOString(),
    timezone: "UTC",
    incident_id: incident.id.slice(0, 8),
    incident_url: ackUrl,
    check_name: escapeHtml(incident.Website.project?.name ?? "HTTP check"),
    target_url: escapeHtml(url),
    region: process.env.REGION_ID || "default",
    environment: "Production",
    outage_duration_human: minutes === 0 ? "Just now" : `${minutes} minutes`,
    outage_duration_seconds: minutes * 60,
    current_status: "DOWN",
    status_code: incident.status_code ?? 0,
    error_summary: escapeHtml(incident.cause || "The service did not answer"),
    affected_checks: "HTTP check",
    notes_or_preliminary_rca: notes,
    org_name: "Avadhi",
    org_address: "avadhi.bearerop.in",
  });
  const text = `${name} (${url}) is down: ${incident.cause || "no answer"}. ${notes} ${ackUrl}`;

  await Promise.all(recipients.map((to) => sendMail(to, subject, text, html)));
  console.log(`Incident ${incident.id}: level ${level} told ${recipients.length} address(es)`);
}

/** It is down. Opens an incident unless one is open, and tells level 1. */
export async function reportDown(websiteId: string, cause: string, statusCode: number | null, since: Date | null = null) {
  // Paused while its last check was still running.
  const watched = await prismaClient.website.count({ where: { id: websiteId, pausedAt: null, OR: [{ project_id: null }, { project: { pausedAt: null } }] } });
  if (watched === 0) return null;
  const open = await prismaClient.incident.findFirst({ where: { website_id: websiteId, resolvedAt: null }, select: { id: true } });
  if (open) return open.id;

  let created: OpenIncident;
  try {
    created = await prismaClient.incident.create({
      data: {
        website_id: websiteId,
        // It began with the first failed check, not with the one that made sure.
        ...(since ? { startedAt: since } : {}),
        cause: cause.slice(0, 300),
        status_code: statusCode,
        ackToken: randomBytes(24).toString("base64url"),
      },
      include: withContext,
    });
  } catch (error: any) {
    // Another failed check opened it between the look above and this write.
    if (error?.code === "P2002") return null;
    throw error;
  }
  await escalate(created, new Date());
  return created.id;
}

/** A good check. Closes what is open and tells everyone who was alerted. */
export async function reportUp(websiteId: string) {
  const open = await prismaClient.incident.findMany({ where: { website_id: websiteId, resolvedAt: null }, include: withContext });
  const now = new Date();
  for (const incident of open) {
    const closed = await prismaClient.incident.updateMany({ where: { id: incident.id, resolvedAt: null }, data: { resolvedAt: now } });
    if (closed.count === 0 || incident.notified.length === 0) continue;

    const { name, url } = incident.Website;
    const minutes = Math.max(1, Math.round((now.getTime() - incident.startedAt.getTime()) / 60_000));
    const subject = `${name} is back up`;
    const text = `${name} (${url}) answered again after about ${minutes} minutes. The incident is closed.`;
    const html = `<div style="font-family:Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#111827">
<p style="margin:0 0 8px"><strong style="color:#0d9488">${escapeHtml(name)} is back up.</strong></p>
<p style="margin:0 0 8px">It answered again after about ${minutes} minutes. The incident is closed.</p>
<p style="margin:0;color:#6b7280;font-size:13px">${escapeHtml(url)} · Avadhi</p></div>`;
    await Promise.all(incident.notified.map((to) => sendMail(to, subject, text, html)));
  }
}

/** Paused: what is open is closed without telling anyone, and nothing counts from before. */
export async function closeQuietly(where: Prisma.WebsiteWhereInput) {
  const now = new Date();
  await prismaClient.$transaction([
    prismaClient.incident.updateMany({ where: { resolvedAt: null, Website: where }, data: { resolvedAt: now } }),
    prismaClient.website.updateMany({ where, data: { failStreak: 0, passStreak: 0, failingSince: null, nextCheckAt: now } }),
  ]);
}

/** Raises every open, unacknowledged incident whose next level is due. */
export async function escalateDue(now = new Date()) {
  const open = await prismaClient.incident.findMany({
    where: { resolvedAt: null, acknowledgedAt: null },
    include: withContext,
    take: 200,
  });
  for (const incident of open) {
    try {
      await escalate(incident, now);
    } catch (error) {
      console.error(`Escalating incident ${incident.id} failed:`, error);
    }
  }
}

/** Marks an open incident as acknowledged. False when there was nothing to mark. */
export async function acknowledge(where: { id: string } | { ackToken: string }) {
  const result = await prismaClient.incident.updateMany({
    where: { ...where, resolvedAt: null, acknowledgedAt: null },
    data: { acknowledgedAt: new Date() },
  });
  return result.count > 0;
}

export const ADDRESS = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

/** Checks an escalation policy as sent by the dashboard. */
export function cleanSteps(input: unknown): { steps: Omit<Step, "position">[] } | { error: string } {
  if (!Array.isArray(input)) return { error: "Send the levels as a list" };
  if (input.length > MAX_STEPS) return { error: `Use at most ${MAX_STEPS} levels` };

  const steps: Omit<Step, "position">[] = [];
  let previous = -1;
  for (const [index, entry] of input.entries()) {
    const level = index + 1;
    const afterMinutes = index === 0 ? 0 : Number(entry?.afterMinutes);
    if (!Number.isInteger(afterMinutes) || afterMinutes < 0 || afterMinutes > MAX_WAIT_MINUTES) {
      return { error: `Level ${level}: the wait must be between 0 and ${MAX_WAIT_MINUTES} minutes` };
    }
    if (afterMinutes <= previous) return { error: `Level ${level} must wait longer than level ${level - 1}` };
    previous = afterMinutes;

    const raw: unknown[] = Array.isArray(entry?.emails) ? entry.emails : [];
    const emails = [...new Set(raw.map((value) => String(value).trim().toLowerCase()).filter(Boolean))];
    if (emails.length === 0) return { error: `Level ${level} needs at least one address` };
    if (emails.length > MAX_ADDRESSES) return { error: `Level ${level}: use at most ${MAX_ADDRESSES} addresses` };
    const bad = emails.find((email) => email.length > 254 || !ADDRESS.test(email));
    if (bad) return { error: `Level ${level}: "${bad.slice(0, 60)}" is not an email address` };
    steps.push({ afterMinutes, emails });
  }
  return { steps };
}
