import { Router } from "express";
import { prismaClient } from "store/client";
import { nextAuthSessionAuth } from "../../middlewares/nextauth";
import { accessOf, type Access, type TeamAction } from "../../utils/access";
import { HttpError, handle } from "../../utils/http";
import { cleanName, cleanSlug } from "../../utils/validate";

// Status pages: a public page, and an embeddable widget, that show the state
// of the services their team picked. These routes are the team's side
// (create, change, delete). The public side is served by the web app, which
// reads the same tables through store/metrics.

const statusPagesRouter = Router();

const MAX_PAGES = 10;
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
  teamId: page.team_id,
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
  teamId: string,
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

    // Only the services of the page's own team may be put on it.
    const owned = await prismaClient.website.count({
      where: { project: { team_id: teamId }, id: { in: [...seen] } },
    });
    if (owned !== seen.size) {
      return { status: 400, message: "One of the services could not be found", field: "services" };
    }
    input.services = services;
  }

  return input;
}

const isProblem = (value: CleanInput | Problem): value is Problem => "status" in value;

/** A page the person may do that to. */
async function pageFor(access: Access, id: string, action: TeamAction) {
  const page = await prismaClient.statusPage.findUnique({ where: { id }, select: { id: true, team_id: true } });
  const team = access.team(page?.team_id, action, "Status page");
  return { page: page!, team };
}

const slugTaken = (error: any) => {
  if (error?.code === "P2002") throw new HttpError(409, "That address is taken", "slug");
  throw error;
};

statusPagesRouter.use(nextAuthSessionAuth);

statusPagesRouter.get(
  "/",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const org = access.org(req.query.org);
    const pages = await prismaClient.statusPage.findMany({
      where: { team_id: { in: access.teamsIn(org.id).map((team) => team.id) } },
      orderBy: { createdAt: "asc" },
      include: withServices,
    });
    return pages.map(toDto);
  })
);

// Whether an address is free, for the form to say so while the user types.
statusPagesRouter.get(
  "/slug-available",
  handle(async (req) => {
    const slug = cleanSlug(req.query.slug);
    if ("error" in slug) return { available: false, reason: slug.error };
    const existing = await prismaClient.statusPage.findUnique({ where: { slug: slug.slug }, select: { id: true } });
    const available = !existing || existing.id === req.query.except;
    return { available, reason: available ? null : "That address is taken" };
  })
);

statusPagesRouter.post(
  "/",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const teamId =
      typeof req.body?.teamId === "string" && req.body.teamId
        ? req.body.teamId
        : access.teamsIn(access.org(req.body?.org).id, "team.operate")[0]?.id;
    const team = access.team(teamId, "team.operate");

    const input = await readInput(req.body, team.id, ["title", "slug", "services"]);
    if (isProblem(input)) throw new HttpError(input.status, input.message, input.field);

    const count = await prismaClient.statusPage.count({ where: { team: { org_id: team.orgId } } });
    if (count >= MAX_PAGES) throw new HttpError(400, `An organization can have up to ${MAX_PAGES} status pages`);

    const page = await prismaClient.statusPage
      .create({
        data: {
          title: input.title!,
          slug: input.slug!,
          description: input.description ?? null,
          user_id: req.userId!,
          team_id: team.id,
          services: {
            create: input.services!.map((service, position) => ({ website_id: service.websiteId, label: service.label, position })),
          },
        },
        include: withServices,
      })
      .catch(slugTaken);
    return toDto(page!);
  }, 201)
);

statusPagesRouter.patch(
  "/:id",
  handle(async (req) => {
    const { page: existing, team } = await pageFor(await accessOf(req.userId!), req.params.id as string, "team.operate");
    const id = existing.id;

    const input = await readInput(req.body, team.id, []);
    if (isProblem(input)) throw new HttpError(input.status, input.message, input.field);

    const page = await prismaClient
      .$transaction(async (tx) => {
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
      })
      .catch(slugTaken);
    return toDto(page!);
  })
);

statusPagesRouter.delete(
  "/:id",
  handle(async (req) => {
    const { page } = await pageFor(await accessOf(req.userId!), req.params.id as string, "team.operate");
    await prismaClient.statusPage.delete({ where: { id: page.id } });
  })
);

export default statusPagesRouter;
