import { createHash, randomBytes } from "node:crypto";
import { prismaClient } from "store/client";

export const FIRST_TEAM = "General";

/** "Acme Inc" becomes acme-inc-3f9a1c: readable, and never taken. */
const slugFor = (name: string) => {
  const base = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, 30)
    .replace(/^-+|-+$/g, "");
  return `${base || "org"}-${randomBytes(3).toString("hex")}`;
};

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");

/** A new organization with its first team; the creator owns one and leads the other. */
export async function createOrganization(userId: string, name: string) {
  const org = await prismaClient.organization.create({
    data: {
      name,
      slug: slugFor(name),
      members: { create: { user_id: userId, role: "OWNER" } },
      teams: { create: { name: FIRST_TEAM, members: { create: { user_id: userId, role: "LEAD" } } } },
    },
    include: { teams: true },
  });
  await adoptOrphans(userId);
  return org;
}

/**
 * Gives projects and status pages without a team to the first team their
 * creator leads. Only an API from before teams existed can leave any behind,
 * in the minutes while it is being replaced.
 */
export async function adoptOrphans(userId?: string) {
  const [projects, pages] = await Promise.all([
    prismaClient.project.findMany({ where: { team_id: null, user_id: userId ?? { not: null } }, select: { user_id: true } }),
    prismaClient.statusPage.findMany({ where: { team_id: null, user_id: userId ?? { not: null } }, select: { user_id: true } }),
  ]);
  for (const owner of new Set([...projects, ...pages].map((row) => row.user_id as string))) {
    const lead = await prismaClient.teamMember.findFirst({ where: { user_id: owner, role: "LEAD" }, orderBy: { createdAt: "asc" } });
    if (!lead) continue;
    await prismaClient.project.updateMany({ where: { team_id: null, user_id: owner }, data: { team_id: lead.team_id } });
    await prismaClient.statusPage.updateMany({ where: { team_id: null, user_id: owner }, data: { team_id: lead.team_id } });
  }
}

export async function audit(orgId: string, actor: { id: string; name?: string | null; email: string }, action: string, target = "") {
  await prismaClient.auditEntry.create({
    data: { org_id: orgId, actor_id: actor.id, actor: actor.name || actor.email, action, target: target.slice(0, 200) },
  });
}
