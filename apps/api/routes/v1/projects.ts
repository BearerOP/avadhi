import { Router } from "express";
import { prismaClient } from "store/client";
import { nextAuthSessionAuth } from "../../middlewares/nextauth";
import { invalidate } from "../../utils/cache";
import { cleanName } from "../../utils/validate";
import { cleanSteps, effectiveSteps } from "../../utils/escalation";

// Projects group services. They are created with their first service (POST
// /website) and removed with their last, so only renaming and removing a
// whole project live here.
const projectsRouter = Router();

projectsRouter.patch("/:id", nextAuthSessionAuth, async (req, res) => {
  try {
    const userId = req.userId as string;
    const name = cleanName(req.body?.name);
    if ("error" in name) {
      res.status(400).json({ message: name.error, field: "name" });
      return;
    }

    const { count } = await prismaClient.project.updateMany({
      where: { id: req.params.id as string, user_id: userId },
      data: { name: name.name },
    });
    if (count === 0) {
      res.status(404).json({ message: "Project not found" });
      return;
    }
    invalidate(userId);
    res.status(200).json({ message: "Project updated successfully" });
  } catch (error) {
    console.error("Update project error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

// Removes the project and, through the cascade, every service in it.
projectsRouter.delete("/:id", nextAuthSessionAuth, async (req, res) => {
  try {
    const userId = req.userId as string;
    const { count } = await prismaClient.project.deleteMany({
      where: { id: req.params.id as string, user_id: userId },
    });
    if (count === 0) {
      res.status(404).json({ message: "Project not found" });
      return;
    }
    invalidate(userId);
    res.status(200).json({ message: "Project deleted successfully" });
  } catch (error) {
    console.error("Delete project error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

// Who is alerted when a service of this project goes down, level by level.
projectsRouter.get("/:id/escalation", nextAuthSessionAuth, async (req, res) => {
  try {
    const project = await prismaClient.project.findFirst({
      where: { id: req.params.id as string, user_id: req.userId as string },
      select: { name: true, escalation: { orderBy: { position: "asc" } }, user: { select: { email: true } } },
    });
    if (!project) {
      res.status(404).json({ message: "Project not found" });
      return;
    }
    res.status(200).json({
      data: {
        project: project.name,
        // False while the project still uses the default: its owner, at once.
        custom: project.escalation.length > 0,
        steps: effectiveSteps(project.escalation, project.user.email).map((step) => ({
          afterMinutes: step.afterMinutes,
          emails: step.emails,
        })),
      },
    });
  } catch (error) {
    console.error("Get escalation error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

projectsRouter.put("/:id/escalation", nextAuthSessionAuth, async (req, res) => {
  try {
    const id = req.params.id as string;
    const cleaned = cleanSteps(req.body?.steps);
    if ("error" in cleaned) {
      res.status(400).json({ message: cleaned.error });
      return;
    }
    const owned = await prismaClient.project.findFirst({ where: { id, user_id: req.userId as string }, select: { id: true } });
    if (!owned) {
      res.status(404).json({ message: "Project not found" });
      return;
    }
    await prismaClient.$transaction([
      prismaClient.escalationStep.deleteMany({ where: { project_id: id } }),
      prismaClient.escalationStep.createMany({
        data: cleaned.steps.map((step, index) => ({ project_id: id, position: index + 1, ...step })),
      }),
    ]);
    res.status(200).json({ message: "Escalation saved" });
  } catch (error) {
    console.error("Save escalation error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

export default projectsRouter;
