import { Router } from "express";
import { prismaClient } from "store/client";
import { nextAuthSessionAuth } from "../../middlewares/nextauth";
import { invalidate } from "../../utils/cache";
import { cleanName } from "../../utils/validate";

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

export default projectsRouter;
