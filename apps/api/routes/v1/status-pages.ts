import { Router } from "express";
import { prismaClient } from "store/client";
import { nextAuthSessionAuth } from "../../middlewares/nextauth";
import { cleanName, cleanSlug } from "../../utils/validate";

// Status pages: a public page, and an embeddable widget, that show the state
// of the services their owner picked. These routes are the owner's side
// (create, change, delete). The public side is served by the web app, which
// reads the same tables through store/metrics.

const statusPagesRouter = Router();

const MAX_PAGES = 5;
const MAX_SERVICES_PER_PAGE = 30;
const MAX_DESCRIPTION = 200;

const withServices = {
  services: { orderBy: [{ position: "asc" as const }, { createdAt: "asc" as const }] },
};

type PageWithServices = Awaited<
  ReturnType<typeof prismaClient.statusPage.findFirstOrThrow<{ include: typeof withServices }>>
>;

const toDto = (page: PageWithServices) => ({
  id: page.id,
  slug: page.slug,
  title: page.title,
  description: page.description,
  createdAt: page.createdAt,
  updatedAt: page.updatedAt,
  services: page.services.map((entry) => ({
    websiteId: entry.website_id,
    label: entry.label,
  })),
});

interface Problem {
  status: number;
  message: string;
  field?: string;
}

interface CleanInput {
  title?: string;
  slug?: string;
  description?: string | null;
  services?: { websiteId: string; label: string | null }[];
}

// Checks the parts of the body that are present. `required` lists what must be.
async function readInput(
  body: any,
  userId: string,
  required: (keyof CleanInput)[]
): Promise<CleanInput | Problem> {
  const input: CleanInput = {};
  const has = (key: keyof CleanInput) => body?.[key] !== undefined || required.includes(key);

  if (has("title")) {
    const title = cleanName(body?.title, 80);
    if ("error" in title) return { status: 400, message: title.error, field: "title" };
    input.title = title.name;
  }

  if (has("slug")) {
    const slug = cleanSlug(body?.slug);
    if ("error" in slug) return { status: 400, message: slug.error, field: "slug" };
    input.slug = slug.slug;
  }

  if (body?.description !== undefined) {
    if (body.description !== null && typeof body.description !== "string") {
      return { status: 400, message: "The description must be text", field: "description" };
    }
    const description = (body.description ?? "").trim();
    if (description.length > MAX_DESCRIPTION) {
      return {
        status: 400,
        message: `Keep the description under ${MAX_DESCRIPTION} characters`,
        field: "description",
      };
    }
    input.description = description || null;
  }

  if (has("services")) {
    if (!Array.isArray(body?.services)) {
      return { status: 400, message: "Choose the services to show", field: "services" };
    }
    if (body.services.length > MAX_SERVICES_PER_PAGE) {
      return {
        status: 400,
        message: `A page can show up to ${MAX_SERVICES_PER_PAGE} services`,
        field: "services",
      };
    }

    const services: { websiteId: string; label: string | null }[] = [];
    const seen = new Set<string>();
    for (const entry of body.services) {
      const websiteId = typeof entry === "string" ? entry : entry?.websiteId;
      if (typeof websiteId !== "string" || seen.has(websiteId)) {
        return { status: 400, message: "The list of services is not valid", field: "services" };
      }
      seen.add(websiteId);

      let label: string | null = null;
      if (typeof entry === "object" && typeof entry?.label === "string" && entry.label.trim()) {
        const cleaned = cleanName(entry.label);
        if ("error" in cleaned) return { status: 400, message: cleaned.error, field: "services" };
        label = cleaned.name;
      }
      services.push({ websiteId, label });
    }

    // Only the owner's own services may be put on a page.
    const owned = await prismaClient.website.count({
      where: { user_id: userId, id: { in: [...seen] } },
    });
    if (owned !== seen.size) {
      return { status: 400, message: "One of the services could not be found", field: "services" };
    }
    input.services = services;
  }

  return input;
}

const isProblem = (value: CleanInput | Problem): value is Problem => "status" in value;

statusPagesRouter.get("/", nextAuthSessionAuth, async (req, res) => {
  try {
    const pages = await prismaClient.statusPage.findMany({
      where: { user_id: req.userId as string },
      orderBy: { createdAt: "asc" },
      include: withServices,
    });

    res.status(200).json({ message: "Status pages fetched successfully", data: pages.map(toDto) });
  } catch (error) {
    console.error("Get status pages error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

// Whether an address is free, for the form to say so while the user types.
statusPagesRouter.get("/slug-available", nextAuthSessionAuth, async (req, res) => {
  try {
    const slug = cleanSlug(req.query.slug);
    if ("error" in slug) {
      res.status(200).json({ data: { available: false, reason: slug.error } });
      return;
    }

    const existing = await prismaClient.statusPage.findUnique({
      where: { slug: slug.slug },
      select: { id: true, user_id: true },
    });
    const mine = existing?.id === req.query.except && existing?.user_id === req.userId;

    res.status(200).json({
      data: {
        available: !existing || mine,
        reason: !existing || mine ? null : "That address is taken",
      },
    });
  } catch (error) {
    console.error("Slug check error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

statusPagesRouter.post("/", nextAuthSessionAuth, async (req, res) => {
  try {
    const userId = req.userId as string;

    const input = await readInput(req.body, userId, ["title", "slug", "services"]);
    if (isProblem(input)) {
      res.status(input.status).json({ message: input.message, field: input.field });
      return;
    }

    const count = await prismaClient.statusPage.count({ where: { user_id: userId } });
    if (count >= MAX_PAGES) {
      res.status(400).json({ message: `You can have up to ${MAX_PAGES} status pages` });
      return;
    }

    const page = await prismaClient.statusPage.create({
      data: {
        title: input.title!,
        slug: input.slug!,
        description: input.description ?? null,
        user_id: userId,
        services: {
          create: input.services!.map((service, position) => ({
            website_id: service.websiteId,
            label: service.label,
            position,
          })),
        },
      },
      include: withServices,
    });

    res.status(201).json({ message: "Status page created successfully", data: toDto(page) });
  } catch (error: any) {
    if (error.code === "P2002") {
      res.status(409).json({ message: "That address is taken", field: "slug" });
      return;
    }
    console.error("Create status page error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

statusPagesRouter.patch("/:id", nextAuthSessionAuth, async (req, res) => {
  try {
    const userId = req.userId as string;
    const id = req.params.id as string;

    const existing = await prismaClient.statusPage.findFirst({
      where: { id, user_id: userId },
      select: { id: true },
    });
    if (!existing) {
      res.status(404).json({ message: "Status page not found" });
      return;
    }

    const input = await readInput(req.body, userId, []);
    if (isProblem(input)) {
      res.status(input.status).json({ message: input.message, field: input.field });
      return;
    }

    const page = await prismaClient.$transaction(async (tx) => {
      if (input.services) {
        await tx.statusPageService.deleteMany({ where: { status_page_id: id } });
        await tx.statusPageService.createMany({
          data: input.services.map((service, position) => ({
            status_page_id: id,
            website_id: service.websiteId,
            label: service.label,
            position,
          })),
        });
      }
      return tx.statusPage.update({
        where: { id },
        data: {
          ...(input.title !== undefined && { title: input.title }),
          ...(input.slug !== undefined && { slug: input.slug }),
          ...(input.description !== undefined && { description: input.description }),
        },
        include: withServices,
      });
    });

    res.status(200).json({ message: "Status page updated successfully", data: toDto(page) });
  } catch (error: any) {
    if (error.code === "P2002") {
      res.status(409).json({ message: "That address is taken", field: "slug" });
      return;
    }
    console.error("Update status page error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

statusPagesRouter.delete("/:id", nextAuthSessionAuth, async (req, res) => {
  try {
    const result = await prismaClient.statusPage.deleteMany({
      where: { id: req.params.id as string, user_id: req.userId as string },
    });

    if (result.count === 0) {
      res.status(404).json({ message: "Status page not found" });
      return;
    }

    res.status(200).json({ message: "Status page deleted successfully" });
  } catch (error) {
    console.error("Delete status page error:", error);
    res.status(500).json({ message: "Internal server error" });
  }
});

export default statusPagesRouter;
