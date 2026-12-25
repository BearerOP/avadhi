import { createHash, randomBytes } from "node:crypto";
import { prismaClient, type Prisma } from "store/client";
import { accessOf } from "./access";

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

/** Held while roles and places change, so that two changes at once cannot miss each other. */
export const lockOrg = (tx: Prisma.TransactionClient, orgId: string) => tx.$queryRaw`SELECT "id" FROM "Organization" WHERE "id" = ${orgId} FOR UPDATE`;

/**
 * After someone's role or team changed: withdraws the invitations they sent
 * and could not send any more, and takes them off the alert levels of teams
 * they no longer see. Returns the addresses whose invitation is gone.
 */
export async function settle(tx: Prisma.TransactionClient, orgId: string, userId: string): Promise<string[]> {
  const access = await accessOf(userId, tx);
  const sent = await tx.invitation.findMany({ where: { org_id: orgId, invited_by: userId }, select: { id: true, email: true, orgRole: true, team_id: true } });
  const withdrawn = sent.filter((invitation) => !access.mayInvite(orgId, invitation));
  await tx.invitation.deleteMany({ where: { id: { in: withdrawn.map((invitation) => invitation.id) } } });

  const unseen = { org_id: orgId, id: { notIn: access.teamIds() } };
  const naming = await tx.escalationStep.findMany({ where: { users: { has: userId }, OR: [{ team: unseen }, { project: { team: unseen } }] }, select: { project_id: true, team_id: true } });
  const owners = new Map(naming.map((step) => [step.project_id ?? step.team_id, step.project_id ? { project_id: step.project_id } : { team_id: step.team_id! }]));
  for (const owner of owners.values()) {
    const steps = await tx.escalationStep.findMany({ where: owner, orderBy: { position: "asc" } });
    const left = steps
      .map(({ afterMinutes, emails, users, roles, channels }) => ({ afterMinutes, emails, users: users.filter((id) => id !== userId), roles, channels }))
      .filter((step) => step.emails.length + step.users.length + step.roles.length + step.channels.length > 0)
      // Whoever is first now is told at once.
      .map((step, index) => ({ ...owner, position: index + 1, ...step, afterMinutes: index === 0 ? 0 : step.afterMinutes }));
    await tx.escalationStep.deleteMany({ where: owner });
    await tx.escalationStep.createMany({ data: left });
  }
  return withdrawn.map((invitation) => invitation.email);
}
