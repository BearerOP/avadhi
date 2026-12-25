import { randomUUID } from "node:crypto";
import { runCheck } from "checker";
import { Router } from "express";
import { prismaClient, type Prisma } from "store/client";
import { recordPauses } from "store/checks";
import { getServiceDetail, isRangeKey, monitorColumns, summarizeServices, type ServiceSummary } from "store/metrics";
import { nextAuthSessionAuth } from "../../middlewares/nextauth";
import { accessOf, projectFor, websiteFor } from "../../utils/access";
import { cached, invalidate } from "../../utils/cache";
import { HttpError, handle, valid } from "../../utils/http";
import { afresh, readMonitor, toForm, toRow } from "../../utils/monitor";
import { MAX_SERVICES } from "../../utils/limits";
import { cleanName, readPaused } from "../../utils/validate";
import { readSiteMeta } from "../../utils/site-meta";
import { closeQuietly, startTest } from "../../utils/escalation";
import { alertContext, describeLevels, policyFor, policyOf } from "../../utils/policy";

const websitesRouter = Router();
websitesRouter.use(nextAuthSessionAuth);

// How long computed figures are reused.
const OVERVIEW_TTL_MS = 30_000;
const DETAIL_TTL_MS = 20_000;
// While a first check or a second look is seconds away.
const SOON_TTL_MS = 2_000;
const soon = (service: ServiceSummary) => service.status === "pending" || service.confirming;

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
    const figures = await cached(org.id, `overview:${[...teamIds].sort().join()}`, (value) => (value.services.some(soon) ? SOON_TTL_MS : OVERVIEW_TTL_MS), async () => {
      const [projects, websites] = await Promise.all([
        prismaClient.project.findMany({
          where: { team_id: { in: teamIds } },
          orderBy: { createdAt: "asc" },
          select: { id: true, name: true, createdAt: true, team_id: true, pausedAt: true },
        }),
        prismaClient.website.findMany({
          where: { project: { team_id: { in: teamIds } } },
          orderBy: { createdAt: "asc" },
          select: monitorColumns,
        }),
      ]);
      return {
        generatedAt: new Date().toISOString(),
        projects: projects.map((project) => ({
          id: project.id,
          name: project.name,
          teamId: project.team_id,
          paused: project.pausedAt !== null,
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

/** What is given back of a monitor that was saved. Its secrets are never in an answer. */
const PLAIN = { id: true, name: true, url: true, project_id: true } as const;

// "Run once now": the check as the form has it, without saving anything. It
// goes out from here to an address of the person's choice, so not too often.
const TESTS_A_MINUTE = 10;
const tests = new Map<string, number[]>();
const mayTest = (userId: string) => {
  const now = Date.now();
  if (tests.size > 1000) tests.clear();
  const recent = (tests.get(userId) ?? []).filter((at) => at > now - 60_000);
  if (recent.length >= TESTS_A_MINUTE) return false;
  tests.set(userId, [...recent, now]);
  return true;
};

websitesRouter.post(
  "/test",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const body = req.body ?? {};
    const stored = typeof body.id === "string" ? (await websiteFor(access, body.id, "team.operate")).website : null;
    if (!stored && access.teamsIn(access.org(body.org).id, "team.operate").length === 0) throw new HttpError(403, "Your role does not allow this");
    const { spec } = readMonitor(body, stored);
    if (!mayTest(req.userId!)) throw new HttpError(429, "That is a lot of tests. Try again in a minute.");
    return runCheck(spec);
  })
);

websitesRouter.post(
  "/",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const body = req.body ?? {};
    const { name } = valid(cleanName(body.name), "name");
    const { spec, schedule } = readMonitor(body, null);

    // A service always lives in a project: an existing one, a new one by the
    // given name, or failing both a new one named after it.
    let project: { connect: { id: string } } | { create: { name: string; team_id: string } };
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
      project = { create: { name: projectName, team_id: team.id } };
    }

    const count = await prismaClient.website.count({ where: { project: { team: { org_id: orgId } } } });
    if (count >= MAX_SERVICES) throw new HttpError(400, `An organization can have up to ${MAX_SERVICES} monitors`);

    // Its secrets are sealed for this id, so it is chosen here.
    const id = randomUUID();
    const website = await prismaClient.website.create({
      data: { id, name, ...toRow(id, spec, schedule), project },
      select: PLAIN,
    });
    invalidate(orgId);
    return website;
  }, 201)
);

/** Another team's status pages must not keep showing what moved to this one. */
const leaveOtherPages = (ids: string[], teamId: string) =>
  prismaClient.statusPageService.deleteMany({ where: { website_id: { in: ids }, StatusPage: { team_id: { not: teamId } } } });

/** A project goes with its last service. */
const removeIfEmpty = (projectId: string | null) =>
  projectId ? prismaClient.project.deleteMany({ where: { id: projectId, websites: { none: {} } } }) : null;

/** Pauses or resumes those that are not yet so. Returns how many changed; resuming leaves the rest and their outages alone. */
async function setPaused(ids: string[], paused: boolean) {
  const count = paused
    ? (await prismaClient.website.updateMany({ where: { id: { in: ids }, pausedAt: null }, data: { pausedAt: new Date() } })).count
    : await prismaClient.$transaction(async (tx) => {
        // Locked, so two at once do not both keep the same pause.
        const resting = (await tx.$queryRaw<{ id: string }[]>`SELECT "id" FROM "Website" WHERE "id" = ANY(${ids}::text[]) AND "pausedAt" IS NOT NULL ORDER BY "id" FOR NO KEY UPDATE`).map(({ id }) => id);
        await recordPauses(tx, resting, "monitor");
        // A check that was queued before the pause may never have run.
        await tx.website.updateMany({ where: { id: { in: resting } }, data: { pausedAt: null, ...afresh(), queuedAt: null } });
        return resting.length;
      });
  // Even those paused already: the closing may have failed that time.
  if (paused) await closeQuietly({ id: { in: ids } });
  return count;
}

/** Moves monitors to another project. Those of a paused one rested until now. */
async function moveTo(tx: Prisma.TransactionClient, ids: string[], projectId: string) {
  const moving = await tx.website.findMany({ where: { id: { in: ids }, NOT: { project_id: projectId } }, select: { id: true } });
  await recordPauses(tx, moving.map(({ id }) => id), "project");
  await tx.website.updateMany({ where: { id: { in: ids } }, data: { project_id: projectId } });
}

// The same change for several monitors: pause, resume, or move to a project
// (an existing one, or a new one by its name). All of them or none.
websitesRouter.post(
  "/bulk",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const body = req.body ?? {};
    const ids = Array.isArray(body.ids) ? [...new Set(body.ids.filter((id: unknown): id is string => typeof id === "string"))] as string[] : [];
    if (ids.length === 0 || ids.length > MAX_SERVICES) throw new HttpError(400, "Choose the monitors to change");

    const websites = await prismaClient.website.findMany({
      where: { id: { in: ids } },
      orderBy: { createdAt: "asc" },
      select: { id: true, project_id: true, project: { select: { team_id: true, pausedAt: true } } },
    });
    if (websites.length !== ids.length) throw new HttpError(404, "Monitor not found");
    const teams = websites.map((website) => access.team(website.project?.team_id, "team.operate", "Monitor"));
    const { orgId } = teams[0]!;
    if (teams.some((team) => team.orgId !== orgId)) throw new HttpError(400, "Those monitors are in different organizations");

    if (body.action === "pause" || body.action === "resume") {
      const paused = body.action === "pause";
      const changed = await setPaused(ids, paused);
      invalidate(orgId);
      // A monitor in a paused project does not run until the project does.
      return { changed, held: paused ? 0 : websites.filter((website) => website.project?.pausedAt).length };
    }

    if (body.action !== "move") throw new HttpError(400, "Choose what to do with them");
    let target: { id: string; teamId: string };
    if (typeof body.projectId === "string" && body.projectId) {
      const found = await projectFor(access, body.projectId, "team.operate");
      if (found.team.orgId !== orgId) throw new HttpError(400, "That project is in another organization", "project");
      target = { id: found.project.id, teamId: found.team.id };
    } else {
      // A new project belongs to the team of the first monitor.
      const { name } = valid(cleanName(body.projectName), "project");
      const created = await prismaClient.project.create({ data: { name, team_id: teams[0]!.id } });
      target = { id: created.id, teamId: teams[0]!.id };
    }
    await leaveOtherPages(ids, target.teamId);
    await prismaClient.$transaction((tx) => moveTo(tx, ids, target.id));
    for (const left of new Set(websites.map((website) => website.project_id))) await removeIfEmpty(left);
    invalidate(orgId);
    return { changed: ids.length, held: 0 };
  })
);

websitesRouter.patch(
  "/:id",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const body = req.body ?? {};
    const { website, team } = await websiteFor(access, req.params.id as string, "team.operate");

    const data: Prisma.WebsiteUncheckedUpdateInput = {};
    let projectId: string | null = null;
    if (body.name !== undefined) data.name = valid(cleanName(body.name), "name").name;
    // The settings are sent whole or not at all.
    if (body.url !== undefined) {
      const { spec, schedule } = readMonitor(body, website);
      Object.assign(data, toRow(website.id, spec, schedule));
      // What was counted was counted with the old settings.
      Object.assign(data, afresh());
      // Another address has another certificate, not yet warned about.
      if (spec.url !== website.url) Object.assign(data, { certExpiresAt: null, certWarned: null });
    }
    if (body.projectId !== undefined) {
      const target = await projectFor(access, String(body.projectId), "team.operate");
      if (target.team.orgId !== team.orgId) throw new HttpError(400, "That project is in another organization", "project");
      projectId = target.project.id;
      if (target.team.id !== team.id) await leaveOtherPages([website.id], target.team.id);
    }
    if (Object.keys(data).length === 0 && !projectId) throw new HttpError(400, "Nothing to change was sent");

    const updated = await prismaClient.$transaction(async (tx) => {
      if (projectId) await moveTo(tx, [website.id], projectId);
      return tx.website.update({ where: { id: website.id }, data, select: PLAIN });
    });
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

websitesRouter.get(
  "/:id/settings",
  handle(async (req) => {
    const { website, team } = await websiteFor(await accessOf(req.userId!), req.params.id as string, "team.operate");
    return { ...toForm(website), teamId: team.id };
  })
);

websitesRouter.put(
  "/:id/paused",
  handle(async (req) => {
    const { website, team } = await websiteFor(await accessOf(req.userId!), req.params.id as string, "team.operate");
    await setPaused([website.id], readPaused(req.body));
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
    const detail = await cached(team.orgId, `detail:${website.id}:${range}`, (value) => (soon(value.service) ? SOON_TTL_MS : DETAIL_TTL_MS), async () =>
      getServiceDetail(await prismaClient.website.findUniqueOrThrow({ where: { id: website.id }, select: monitorColumns }), range)
    );
    return { ...detail, team: { id: team.id, name: team.name }, canOperate: access.can(team.id, "team.operate") };
  })
);

// What the monitored site says about itself: its title, description and
// share image, for the service page's preview.
websitesRouter.get(
  "/:id/meta",
  handle(async (req) => {
    const { website } = await websiteFor(await accessOf(req.userId!), req.params.id as string, "team.view");
    if (!/^https?:/.test(website.url)) return { title: null, description: null, image: null, fetchedAt: new Date().toISOString() };
    return readSiteMeta(website.url);
  })
);

// The incident that is open for this monitor, if any, the test that is running,
// and who would be told, level by level.
websitesRouter.get(
  "/:id/incident",
  handle(async (req) => {
    const { website } = await websiteFor(await accessOf(req.userId!), req.params.id as string, "team.view");
    const [{ project }, running] = await Promise.all([
      prismaClient.website.findUniqueOrThrow({ where: { id: website.id }, select: alertContext }),
      prismaClient.incident.findMany({
        where: { website_id: website.id, resolvedAt: null },
        select: { id: true, test: true, startedAt: true, acknowledgedAt: true, acknowledgedBy: true, level: true, policy: true, _count: { select: { recipients: true } } },
      }),
    ]);
    const open = running.find((incident) => !incident.test);
    // An open one climbs the levels it opened with; the next one takes those saved now.
    const levels = (open ? policyOf(open, project) : policyFor(project)).steps.length;
    return {
      levels,
      who: describeLevels(policyFor(project), project?.team),
      test: running.find((incident) => incident.test)?.id ?? null,
      open: open
        ? {
            id: open.id,
            startedAt: open.startedAt.toISOString(),
            acknowledgedAt: open.acknowledgedAt?.toISOString() ?? null,
            acknowledgedBy: open.acknowledgedBy,
            level: open.level === 0 ? 0 : ((open.level - 1) % levels) + 1,
            notified: open._count.recipients,
          }
        : null,
    };
  })
);

const TEST_ALERTS_AN_HOUR = 6;

// Sends a real alert that says it is a test, by the whole way a real one goes.
websitesRouter.post(
  "/:id/test-alert",
  handle(async (req) => {
    const { website, team } = await websiteFor(await accessOf(req.userId!), req.params.id as string, "team.operate");
    const recent = await prismaClient.incident.count({ where: { test: true, startedAt: { gt: new Date(Date.now() - 3_600_000) }, Website: { project: { team_id: team.id } } } });
    if (recent >= TEST_ALERTS_AN_HOUR) throw new HttpError(429, `A team can send ${TEST_ALERTS_AN_HOUR} test alerts an hour`);
    const id = await startTest(website.id, req.user.name || req.user.email);
    if (!id) throw new HttpError(409, "A test is already running for this monitor");
    return { id };
  }, 201)
);

export default websitesRouter;
