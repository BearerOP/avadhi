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
  return prismaClient.organization.create({
    data: {
      name,
      slug: slugFor(name),
      members: { create: { user_id: userId, role: "OWNER" } },
      teams: { create: { name: FIRST_TEAM, members: { create: { user_id: userId, role: "LEAD" } } } },
    },
    include: { teams: true },
  });
}

export async function audit(orgId: string, actor: { id: string; name?: string | null; email: string }, action: string, target = "") {
  await prismaClient.auditEntry.create({
    data: { org_id: orgId, actor_id: actor.id, actor: actor.name || actor.email, action, target: target.slice(0, 200) },
  });
}
