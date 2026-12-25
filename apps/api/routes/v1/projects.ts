import { Router } from "express";
import { prismaClient } from "store/client";
import { nextAuthSessionAuth } from "../../middlewares/nextauth";
import { accessOf, projectFor } from "../../utils/access";
import { invalidate } from "../../utils/cache";
import { HttpError, handle, valid } from "../../utils/http";
import { cleanName, readPaused } from "../../utils/validate";
import { closeQuietly } from "../../utils/escalation";
import { afresh } from "../../utils/monitor";
import { audit } from "../../utils/orgs";
import { DEFAULT_POLICY, alertContext, describeLevels, readPolicy, savePolicy, savedPolicy } from "../../utils/policy";
import { choicesOf, readTeam } from "./teams";

// Projects group services. They are created with their first service (POST
// /website) and removed with their last, so only renaming, moving to another
// team and removing a whole project live here.
const projectsRouter = Router();
projectsRouter.use(nextAuthSessionAuth);

projectsRouter.patch(
  "/:id",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const { project, team } = await projectFor(access, req.params.id as string, "team.operate");
    const body = req.body ?? {};
    const data: { name?: string; team_id?: string } = {};
    if (body.name !== undefined) data.name = valid(cleanName(body.name), "name").name;
    if (body.teamId !== undefined) {
      const target = access.team(String(body.teamId), "team.operate");
      if (target.orgId !== team.orgId) throw new HttpError(400, "That team is in another organization", "team");
      data.team_id = target.id;
    }
    if (Object.keys(data).length === 0) throw new HttpError(400, "Nothing to change was sent");

    await prismaClient.project.update({ where: { id: project.id }, data });
    // The old team's status pages must not keep showing what it gave away.
    if (data.team_id && data.team_id !== team.id) {
      await prismaClient.statusPageService.deleteMany({
        where: { Website: { project_id: project.id }, StatusPage: { team_id: { not: data.team_id } } },
      });
      // Nor may levels that name the old team's channels and people stay.
      await prismaClient.escalationStep.deleteMany({ where: { project_id: project.id } });
    }
    invalidate(team.orgId);
  })
);

// Stops or restarts every monitor in the project. A monitor that was paused on
// its own stays so.
projectsRouter.put(
  "/:id/paused",
  handle(async (req) => {
    const { project, team } = await projectFor(await accessOf(req.userId!), req.params.id as string, "team.operate");
    const paused = readPaused(req.body);
    const { count } = await prismaClient.project.updateMany({ where: { id: project.id, pausedAt: paused ? null : { not: null } }, data: { pausedAt: paused ? new Date() : null } });
    // Even when it was paused already: the closing may have failed that time.
    if (paused) await closeQuietly({ project_id: project.id });
    // Resuming what runs must not touch its outage.
    if (count > 0 && !paused) await prismaClient.website.updateMany({ where: { project_id: project.id, pausedAt: null }, data: { ...afresh(), queuedAt: null } });
    invalidate(team.orgId);
  })
);

// Removes the project and, through the cascade, every service in it.
projectsRouter.delete(
  "/:id",
  handle(async (req) => {
    const { project, team } = await projectFor(await accessOf(req.userId!), req.params.id as string, "team.operate");
    await prismaClient.project.delete({ where: { id: project.id } });
    invalidate(team.orgId);
  })
);

// Who is alerted when a monitor of this project goes down: its own levels, or
// its team's while it has none.
projectsRouter.get(
  "/:id/escalation",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const { project, team } = await projectFor(access, req.params.id as string, "team.view");
    const context = await prismaClient.project.findUniqueOrThrow({ where: { id: project.id }, select: alertContext.project.select });
    const own = savedPolicy(context);
    const teams = savedPolicy(context.team) ?? DEFAULT_POLICY;
    return {
      project: project.name,
      team: { id: team.id, name: team.name },
      canEdit: access.can(team.id, "team.operate"),
      custom: own !== null,
      policy: own ?? teams,
      levels: describeLevels(own ?? teams, context.team),
      teamLevels: describeLevels(teams, context.team),
      ...choicesOf(context.team!),
    };
  })
);

// No levels means the team's.
projectsRouter.put(
  "/:id/escalation",
  handle(async (req) => {
    const { project, team } = await projectFor(await accessOf(req.userId!), req.params.id as string, "team.operate");
    await savePolicy({ project_id: project.id }, readPolicy(req.body, await readTeam(team.id)));
    await audit(team.orgId, req.user, "alerts.changed", project.name);
  })
);

export default projectsRouter;
