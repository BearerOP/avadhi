import { Router } from "express";
import { prismaClient } from "store/client";
import { nextAuthSessionAuth } from "../../middlewares/nextauth";
import { accessOf, projectFor } from "../../utils/access";
import { invalidate } from "../../utils/cache";
import { HttpError, handle, valid } from "../../utils/http";
import { cleanName, readPaused } from "../../utils/validate";
import { alertContext, cleanSteps, closeQuietly, defaultRecipients, effectiveSteps } from "../../utils/escalation";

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
    await prismaClient.project.updateMany({ where: { id: project.id, pausedAt: paused ? null : { not: null } }, data: { pausedAt: paused ? new Date() : null } });
    await closeQuietly({ project_id: project.id });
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

// Who is alerted when a service of this project goes down, level by level.
projectsRouter.get(
  "/:id/escalation",
  handle(async (req) => {
    const { project } = await projectFor(await accessOf(req.userId!), req.params.id as string, "team.view");
    const context = await prismaClient.project.findUniqueOrThrow({ where: { id: project.id }, select: alertContext.project.select });
    return {
      project: project.name,
      // False while the project still uses the default: its team, at once.
      custom: context.escalation.length > 0,
      steps: effectiveSteps(context.escalation, defaultRecipients(context.team)).map((step) => ({
        afterMinutes: step.afterMinutes,
        emails: step.emails,
      })),
    };
  })
);

projectsRouter.put(
  "/:id/escalation",
  handle(async (req) => {
    const { project } = await projectFor(await accessOf(req.userId!), req.params.id as string, "team.operate");
    const { steps } = valid(cleanSteps(req.body?.steps));
    await prismaClient.$transaction([
      prismaClient.escalationStep.deleteMany({ where: { project_id: project.id } }),
      prismaClient.escalationStep.createMany({
        data: steps.map((step, index) => ({ project_id: project.id, position: index + 1, ...step })),
      }),
    ]);
  })
);

export default projectsRouter;
