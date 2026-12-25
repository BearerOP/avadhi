import { Router } from "express";
import { prismaClient } from "store/client";
import { getServiceDetail, isRangeKey, summarizeServices } from "store/metrics";
import { nextAuthSessionAuth } from "../../middlewares/nextauth";
import { cached, invalidate } from "../../utils/cache";
import { cleanName, normalizeUrl } from "../../utils/validate";
import { readSiteMeta } from "../../utils/site-meta";

const websitesRouter = Router();

// How long computed figures are reused. Checks arrive every five minutes.
const OVERVIEW_TTL_MS = 30_000;
const DETAIL_TTL_MS = 20_000;
const MAX_SERVICES = 50;

websitesRouter.get("/", nextAuthSessionAuth, async (req, res) => {
  try {
    const userId = req.userId as string;

    const websites = await prismaClient.website.findMany({
      where: { user_id: userId },
      orderBy: { createdAt: "asc" },
    });

    res.status(200).json({
      message: "Websites fetched successfully",
      data: websites,
    });
  } catch (error) {
    console.error("Get websites error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

// Every service of the signed-in user with its current state, uptime windows
// and 90 days of history: one request draws the whole dashboard.
websitesRouter.get("/overview", nextAuthSessionAuth, async (req, res) => {
  try {
    const userId = req.userId as string;

    const data = await cached(userId, "overview", OVERVIEW_TTL_MS, async () => {
      const [projects, websites] = await Promise.all([
        prismaClient.project.findMany({
          where: { user_id: userId },
          orderBy: { createdAt: "asc" },
          select: { id: true, name: true, createdAt: true },
        }),
        prismaClient.website.findMany({
          where: { user_id: userId },
          orderBy: { createdAt: "asc" },
        }),
      ]);
      return {
        generatedAt: new Date().toISOString(),
        projects: projects.map((project) => ({ ...project, createdAt: project.createdAt.toISOString() })),
        services: await summarizeServices(websites),
      };
    });

    res.status(200).json({ message: "Overview fetched successfully", data });
  } catch (error) {
    console.error("Get overview error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

websitesRouter.post("/", nextAuthSessionAuth, async (req, res) => {
  try {
    const userId = req.userId as string;

    const name = cleanName(req.body?.name);
    if ("error" in name) {
      res.status(400).json({ message: name.error, field: "name" });
      return;
    }
    const url = normalizeUrl(req.body?.url);
    if ("error" in url) {
      res.status(400).json({ message: url.error, field: "url" });
      return;
    }

    const count = await prismaClient.website.count({ where: { user_id: userId } });
    if (count >= MAX_SERVICES) {
      res.status(400).json({ message: `You can monitor up to ${MAX_SERVICES} services` });
      return;
    }

    // A service always lives in a project: an existing one of the owner's, a
    // new one by the given name, or failing both a new one named after it.
    const body = req.body ?? {};
    let project: { connect: { id: string } } | { create: { name: string; user_id: string } };
    if (typeof body.projectId === "string" && body.projectId) {
      const owned = await prismaClient.project.findFirst({
        where: { id: body.projectId, user_id: userId },
        select: { id: true },
      });
      if (!owned) {
        res.status(404).json({ message: "That project was not found", field: "project" });
        return;
      }
      project = { connect: { id: owned.id } };
    } else if (body.projectName !== undefined && body.projectName !== "") {
      const projectName = cleanName(body.projectName);
      if ("error" in projectName) {
        res.status(400).json({ message: projectName.error, field: "project" });
        return;
      }
      project = { create: { name: projectName.name, user_id: userId } };
    } else {
      project = { create: { name: name.name, user_id: userId } };
    }

    const website = await prismaClient.website.create({
      data: { name: name.name, url: url.url, user: { connect: { id: userId } }, project },
    });
    invalidate(userId);

    res.status(201).json({
      message: "Website created successfully",
      data: website,
    });
  } catch (error: any) {
    // Handle unique constraint violation (URL already exists)
    if (error.code === "P2002" && error.meta?.target?.includes("url")) {
      res.status(409).json({ message: "You are already monitoring that address", field: "url" });
      return;
    }

    console.error("Create website error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

websitesRouter.patch("/:id", nextAuthSessionAuth, async (req, res) => {
  try {
    const userId = req.userId as string;
    const { id } = req.params;
    const body = req.body ?? {};

    if (body.name === undefined && body.url === undefined && body.projectId === undefined) {
      res.status(400).json({ message: "At least one field (name, url or project) is required" });
      return;
    }

    const updateData: { name?: string; url?: string; project_id?: string } = {};
    if (body.projectId !== undefined) {
      const owned = await prismaClient.project.findFirst({
        where: { id: String(body.projectId), user_id: userId },
        select: { id: true },
      });
      if (!owned) {
        res.status(404).json({ message: "That project was not found", field: "project" });
        return;
      }
      updateData.project_id = owned.id;
    }
    const before = updateData.project_id
      ? await prismaClient.website.findFirst({ where: { id, user_id: userId }, select: { project_id: true } })
      : null;
    if (body.name !== undefined) {
      const name = cleanName(body.name);
      if ("error" in name) {
        res.status(400).json({ message: name.error, field: "name" });
        return;
      }
      updateData.name = name.name;
    }
    if (body.url !== undefined) {
      const url = normalizeUrl(body.url);
      if ("error" in url) {
        res.status(400).json({ message: url.error, field: "url" });
        return;
      }
      updateData.url = url.url;
    }

    const website = await prismaClient.website.update({
      where: {
        id,
        user_id: userId, // Ensure user can only update their own websites
      },
      data: updateData,
    });
    // Moving the last service out of a project removes the empty project.
    if (before?.project_id && before.project_id !== website.project_id) {
      await prismaClient.project.deleteMany({
        where: { id: before.project_id, user_id: userId, websites: { none: {} } },
      });
    }
    invalidate(userId);

    res.status(200).json({
      message: "Website updated successfully",
      data: website,
    });
  } catch (error: any) {
    if (error.code === "P2025") {
      res.status(404).json({ message: "Website not found" });
      return;
    }
    if (error.code === "P2002") {
      res.status(409).json({ message: "You are already monitoring that address", field: "url" });
      return;
    }
    console.error("Update website error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

websitesRouter.delete("/:id", nextAuthSessionAuth, async (req, res) => {
  try {
    const userId = req.userId as string;
    const { id } = req.params;

    const removed = await prismaClient.website.delete({
      where: {
        id,
        user_id: userId, // Ensure user can only delete their own websites
      },
    });
    // A project is never left empty: it goes with its last service.
    if (removed.project_id) {
      await prismaClient.project.deleteMany({
        where: { id: removed.project_id, user_id: userId, websites: { none: {} } },
      });
    }
    invalidate(userId);

    res.status(200).json({
      message: "Website deleted successfully",
    });
  } catch (error: any) {
    if (error.code === "P2025") {
      res.status(404).json({ message: "Website not found" });
      return;
    }
    console.error("Delete website error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

websitesRouter.get("/status/:websiteId", nextAuthSessionAuth, async (req, res) => {
  try {
    const userId = req.userId as string;
    const { websiteId } = req.params;

    const website = await prismaClient.website.findUnique({
      where: {
        id: websiteId,
        user_id: userId, // Ensure user can only view their own websites
      },
    });

    if (!website) {
      res.status(404).json({ message: "Website not found" });
      return;
    }

    res.status(200).json({
      message: "Website status fetched successfully",
      data: website,
    });
  } catch (error) {
    console.error("Get website status error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

// One service in full: its summary, a response-time series for the chosen
// range (24h, 7d, 30d or 90d), outages and the latest checks.
websitesRouter.get("/:websiteId/summary", nextAuthSessionAuth, async (req, res) => {
  try {
    const userId = req.userId as string;
    const websiteId = req.params.websiteId as string;
    const range = isRangeKey(req.query.range) ? req.query.range : "24h";

    const website = await prismaClient.website.findUnique({
      where: { id: websiteId, user_id: userId },
    });

    if (!website) {
      res.status(404).json({ message: "Website not found" });
      return;
    }

    const data = await cached(userId, `detail:${websiteId}:${range}`, DETAIL_TTL_MS, () =>
      getServiceDetail(website, range)
    );

    res.status(200).json({ message: "Website summary fetched successfully", data });
  } catch (error) {
    console.error("Get website summary error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

// What the monitored site says about itself: its title, description and
// share image, for the service page's preview.
websitesRouter.get("/:websiteId/meta", nextAuthSessionAuth, async (req, res) => {
  try {
    const website = await prismaClient.website.findUnique({
      where: { id: req.params.websiteId as string, user_id: req.userId as string },
      select: { url: true },
    });

    if (!website) {
      res.status(404).json({ message: "Website not found" });
      return;
    }

    res.status(200).json({ data: await readSiteMeta(website.url) });
  } catch (error) {
    console.error("Get website meta error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

// The stored incident that is open for this service, if any: what the
// dashboard needs to show who has been told and to acknowledge it.
websitesRouter.get("/:websiteId/incident", nextAuthSessionAuth, async (req, res) => {
  try {
    const websiteId = req.params.websiteId as string;
    const website = await prismaClient.website.findUnique({
      where: { id: websiteId, user_id: req.userId as string },
      select: { id: true, project: { select: { escalation: { select: { position: true } } } } },
    });
    if (!website) {
      res.status(404).json({ message: "Website not found" });
      return;
    }
    const open = await prismaClient.incident.findFirst({
      where: { website_id: websiteId, resolvedAt: null },
      orderBy: { startedAt: "desc" },
      select: { id: true, startedAt: true, acknowledgedAt: true, level: true, notified: true },
    });
    res.status(200).json({
      data: {
        levels: Math.max(1, website.project?.escalation.length ?? 0),
        open: open && {
          id: open.id,
          startedAt: open.startedAt.toISOString(),
          acknowledgedAt: open.acknowledgedAt?.toISOString() ?? null,
          level: open.level,
          notified: open.notified.length,
        },
      },
    });
  } catch (error) {
    console.error("Get open incident error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

websitesRouter.get("/:websiteId/logs", nextAuthSessionAuth, async (req, res) => {
  try {
    const userId = req.userId as string;
    const { websiteId } = req.params;
    const after = req.query.after || new Date(Date.now() - 60 * 60 * 1000); // default: last 1 hour

    // First verify the website belongs to the user
    const website = await prismaClient.website.findUnique({
      where: {
        id: websiteId,
        user_id: userId, // Ensure user can only view their own websites
      },
    });

    if (!website) {
      res.status(404).json({ message: "Website not found" });
      return;
    }

    // Fetch 5-minute aggregated logs using raw SQL for efficiency
    const logs = await prismaClient.$queryRawUnsafe(`
      SELECT 
        date_trunc('minute', "createdAt") - (EXTRACT(minute from "createdAt")::int % 5) * interval '1 minute' AS interval_start,
        AVG("response_time_ms") AS avg_response_time_ms,
        COUNT(*) AS ping_count,
        BOOL_OR("status" = 'UP') AS is_up
      FROM "WebsiteTick"
      WHERE "website_id" = $1 AND "createdAt" > $2
      GROUP BY interval_start
      ORDER BY interval_start DESC
      LIMIT 12;
    `, websiteId, after);

    res.status(200).json({
      message: "Website logs fetched successfully",
      data: logs,
    });
  } catch (error) {
    console.error("Get website logs error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

websitesRouter.get("/:websiteId/ticks", nextAuthSessionAuth, async (req, res) => {
  try {
    const userId = req.userId as string;
    const { websiteId } = req.params;
    const query = req.query;
    const limit = Math.min(Math.max(Number(query.limit) || 100, 1), 1000);
    const hours = Math.min(Math.max(Number(query.hours) || 24, 1), 24 * 90);

    // The checks of a website are only its owner's to read.
    const website = await prismaClient.website.findUnique({
      where: { id: websiteId, user_id: userId },
      select: { id: true },
    });

    if (!website) {
      res.status(404).json({ message: "Website not found" });
      return;
    }

    const ticks = await prismaClient.websiteTick.findMany({
      where: {
        website_id: websiteId,
        createdAt: {
          gte: new Date(Date.now() - hours * 60 * 60 * 1000),
        },
      },
      orderBy: { createdAt: "desc" },
      take: limit,
      include: {
        Region: true,
      },
    });

    res.status(200).json({
      message: "Website ticks fetched successfully",
      data: ticks,
    });
  } catch (error) {
    console.error("Get website ticks error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

export default websitesRouter;
