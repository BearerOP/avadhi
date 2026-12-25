import { Router } from "express";
import { prismaClient } from "store/client";
import { getServiceDetail, isRangeKey, summarizeServices } from "store/metrics";
import { nextAuthSessionAuth } from "../../middlewares/nextauth";
import { accessOf, projectFor, websiteFor } from "../../utils/access";
import { cached, invalidate } from "../../utils/cache";
import { HttpError, handle, valid } from "../../utils/http";
import { cleanName, normalizeUrl } from "../../utils/validate";
import { readSiteMeta } from "../../utils/site-meta";
import { effectiveSteps, alertContext, defaultRecipients } from "../../utils/escalation";

const websitesRouter = Router();
websitesRouter.use(nextAuthSessionAuth);

// How long computed figures are reused. Checks arrive every five minutes.
const OVERVIEW_TTL_MS = 30_000;
const DETAIL_TTL_MS = 20_000;
const MAX_SERVICES = 50;

// Every service the person can see in one organization, with its state, uptime
// windows and 90 days of history: one request draws the whole dashboard.
websitesRouter.get(
  "/overview",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const org = access.org(req.query.org);
    const teams = access.teamsIn(org.id);
    const teamIds = teams.map((team) => team.id);

    // People with the same teams share an entry; the teams are in the key.
    const figures = await cached(org.id, `overview:${[...teamIds].sort().join()}`, OVERVIEW_TTL_MS, async () => {
      const [projects, websites] = await Promise.all([
        prismaClient.project.findMany({
          where: { team_id: { in: teamIds } },
          orderBy: { createdAt: "asc" },
          select: { id: true, name: true, createdAt: true, team_id: true },
        }),
        prismaClient.website.findMany({
          where: { project: { team_id: { in: teamIds } } },
          orderBy: { createdAt: "asc" },
        }),
      ]);
      return {
        generatedAt: new Date().toISOString(),
        projects: projects.map((project) => ({
          id: project.id,
          name: project.name,
          teamId: project.team_id,
          createdAt: project.createdAt.toISOString(),
        })),
        services: await summarizeServices(websites),
      };
    });

    return {
      ...figures,
      org: { slug: org.slug, name: org.name },
      teams: teams.map((team) => ({ id: team.id, name: team.name, canOperate: access.can(team.id, "team.operate") })),
    };
  })
);

websitesRouter.post(
  "/",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const body = req.body ?? {};
    const { name } = valid(cleanName(body.name), "name");
    const { url } = valid(normalizeUrl(body.url), "url");

    // A service always lives in a project: an existing one, a new one by the
    // given name, or failing both a new one named after it.
    let project: { connect: { id: string } } | { create: { name: string; team_id: string; user_id: string } };
    let orgId: string;
    if (typeof body.projectId === "string" && body.projectId) {
      const found = await projectFor(access, body.projectId, "team.operate");
      orgId = found.team.orgId;
      project = { connect: { id: found.project.id } };
    } else {
      const teamId =
        typeof body.teamId === "string" && body.teamId
          ? body.teamId
          : access.teamsIn(access.org(body.org).id, "team.operate")[0]?.id;
      if (!teamId) throw new HttpError(403, "Your role does not allow adding monitors");
      const team = access.team(teamId, "team.operate");
      orgId = team.orgId;
      const projectName = body.projectName ? valid(cleanName(body.projectName), "project").name : name;
      project = { create: { name: projectName, team_id: team.id, user_id: req.userId! } };
    }

    const count = await prismaClient.website.count({ where: { project: { team: { org_id: orgId } } } });
    if (count >= MAX_SERVICES) throw new HttpError(400, `An organization can have up to ${MAX_SERVICES} monitors`);

    const website = await prismaClient.website.create({
      data: { name, url, user: { connect: { id: req.userId! } }, project },
    });
    invalidate(orgId);
    return website;
  }, 201)
);

/** A project goes with its last service. */
const removeIfEmpty = (projectId: string | null) =>
  projectId ? prismaClient.project.deleteMany({ where: { id: projectId, websites: { none: {} } } }) : null;

websitesRouter.patch(
  "/:id",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const body = req.body ?? {};
    const { website, team } = await websiteFor(access, req.params.id as string, "team.operate");

    const data: { name?: string; url?: string; project_id?: string } = {};
    if (body.name !== undefined) data.name = valid(cleanName(body.name), "name").name;
    if (body.url !== undefined) data.url = valid(normalizeUrl(body.url), "url").url;
    if (body.projectId !== undefined) {
      const target = await projectFor(access, String(body.projectId), "team.operate");
      if (target.team.orgId !== team.orgId) throw new HttpError(400, "That project is in another organization", "project");
      data.project_id = target.project.id;
      // Another team's status pages must not keep showing it.
      if (target.team.id !== team.id) {
        await prismaClient.statusPageService.deleteMany({
          where: { website_id: website.id, StatusPage: { team_id: { not: target.team.id } } },
        });
      }
    }
    if (Object.keys(data).length === 0) throw new HttpError(400, "Nothing to change was sent");

    const updated = await prismaClient.website.update({ where: { id: website.id }, data });
    if (updated.project_id !== website.project_id) await removeIfEmpty(website.project_id);
    invalidate(team.orgId);
    return updated;
  })
);

websitesRouter.delete(
  "/:id",
  handle(async (req) => {
    const { website, team } = await websiteFor(await accessOf(req.userId!), req.params.id as string, "team.operate");
    await prismaClient.website.delete({ where: { id: website.id } });
    await removeIfEmpty(website.project_id);
    invalidate(team.orgId);
  })
);

// Where a service lives, for links from before organizations had addresses.
websitesRouter.get(
  "/:id/place",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const { team } = await websiteFor(access, req.params.id as string, "team.view");
    return { org: access.orgs.find((org) => org.id === team.orgId)!.slug };
  })
);

// One service in full: its summary, a response-time series for the chosen
// range (24h, 7d, 30d or 90d), outages and the latest checks.
websitesRouter.get(
  "/:id/summary",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const { website, team } = await websiteFor(access, req.params.id as string, "team.view");
    const range = isRangeKey(req.query.range) ? req.query.range : "24h";
    const detail = await cached(team.orgId, `detail:${website.id}:${range}`, DETAIL_TTL_MS, () => getServiceDetail(website, range));
    return { ...detail, team: { id: team.id, name: team.name }, canOperate: access.can(team.id, "team.operate") };
  })
);

// What the monitored site says about itself: its title, description and
// share image, for the service page's preview.
websitesRouter.get(
  "/:id/meta",
  handle(async (req) => {
    const { website } = await websiteFor(await accessOf(req.userId!), req.params.id as string, "team.view");
    return readSiteMeta(website.url);
  })
);

// The stored incident that is open for this service, if any: what the
// dashboard needs to show who has been told and to acknowledge it.
websitesRouter.get(
  "/:id/incident",
  handle(async (req) => {
    const { website } = await websiteFor(await accessOf(req.userId!), req.params.id as string, "team.view");
    const [context, open] = await Promise.all([
      prismaClient.website.findUnique({ where: { id: website.id }, select: alertContext }),
      prismaClient.incident.findFirst({
        where: { website_id: website.id, resolvedAt: null },
        orderBy: { startedAt: "desc" },
        select: { id: true, startedAt: true, acknowledgedAt: true, level: true, notified: true },
      }),
    ]);
    return {
      levels: Math.max(1, effectiveSteps(context?.project?.escalation ?? [], defaultRecipients(context?.project?.team)).length),
      open: open && {
        id: open.id,
        startedAt: open.startedAt.toISOString(),
        acknowledgedAt: open.acknowledgedAt?.toISOString() ?? null,
        level: open.level,
        notified: open.notified.length,
      },
    };
  })
);

export default websitesRouter;
