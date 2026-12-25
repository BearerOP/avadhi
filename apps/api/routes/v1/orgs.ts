import { Router } from "express";
import { prismaClient } from "store/client";
import { nextAuthSessionAuth } from "../../middlewares/nextauth";
import { accessOf, orgAllows, type OrgAccess, type OrgRole, type TeamRole } from "../../utils/access";
import { invalidate } from "../../utils/cache";
import { webOrigin } from "../../utils/web";
import { HttpError, handle, valid } from "../../utils/http";
import { ABOUT_LINK, mailHtml, mailText, type MailContent } from "../../utils/mail-layout";
import { sendMail } from "../../utils/notifier";
import { audit, createOrganization, hashToken, lockOrg, newToken, settle } from "../../utils/orgs";
import { ADDRESS, dropTarget } from "../../utils/policy";
import { exportOrganization } from "../../utils/export";
import { MAX_MEMBERS, MAX_PAGES, MAX_SERVICES, MAX_TEAMS } from "../../utils/limits";
import { mailsToday, orgMailLimit, takeMail } from "../../utils/mail-limit";
import { cleanName } from "../../utils/validate";

// Organizations, their teams and people. Which role may do what is decided in
// utils/access.ts; this file adds the rules about roles themselves: nobody
// hands out a role above their own, and an organization keeps an owner.

const orgsRouter = Router();
orgsRouter.use(nextAuthSessionAuth);

const MAX_ORGS = 5;
const INVITES_PER_DAY = 20;
const INVITE_DAYS = 7;

const ORG_ROLES: readonly OrgRole[] = ["OWNER", "ADMIN", "MEMBER"];
const TEAM_ROLES: readonly TeamRole[] = ["LEAD", "RESPONDER", "VIEWER"];
export const ORG_ROLE_NAME: Record<OrgRole, string> = { OWNER: "Owner", ADMIN: "Admin", MEMBER: "Member" };
export const TEAM_ROLE_NAME: Record<TeamRole, string> = { LEAD: "Lead", RESPONDER: "Responder", VIEWER: "Viewer" };

const pick = <T extends string>(value: unknown, allowed: readonly T[], field: string): T => {
  if (!allowed.includes(value as T)) throw new HttpError(400, "Choose a role from the list", field);
  return value as T;
};

orgsRouter.get(
  "/",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    return access.orgs.map((org) => ({
      slug: org.slug,
      name: org.name,
      role: org.role,
      canManage: orgAllows(org.role, "org.manage"),
      teams: access.teamsIn(org.id).map((team) => ({
        id: team.id,
        name: team.name,
        role: team.role,
        canOperate: access.can(team.id, "team.operate"),
        canManage: access.can(team.id, "team.manage"),
      })),
    }));
  })
);

orgsRouter.post(
  "/",
  handle(async (req) => {
    const { name } = valid(cleanName(req.body?.name), "name");
    const owned = await prismaClient.orgMember.count({ where: { user_id: req.userId!, role: "OWNER" } });
    if (owned >= MAX_ORGS) throw new HttpError(400, `You can own up to ${MAX_ORGS} organizations`);
    const org = await createOrganization(req.userId!, name);
    await audit(org.id, req.user, "organization.created", org.name);
    return { slug: org.slug, name: org.name };
  }, 201)
);

orgsRouter.patch(
  "/:org",
  handle(async (req) => {
    const org = (await accessOf(req.userId!)).org(req.params.org, "org.manage");
    const { name } = valid(cleanName(req.body?.name), "name");
    await prismaClient.organization.update({ where: { id: org.id }, data: { name } });
    await audit(org.id, req.user, "organization.renamed", `${org.name} to ${name}`);
    invalidate(org.id);
  })
);

// Everything in it goes: teams, monitors with their history, status pages.
// Its name has to be typed, because nothing brings it back.
orgsRouter.delete(
  "/:org",
  handle(async (req) => {
    const org = (await accessOf(req.userId!)).org(req.params.org, "org.own");
    if (String(req.body?.name ?? "").trim() !== org.name) throw new HttpError(400, "Type the organization's name to delete it", "name");
    await prismaClient.organization.delete({ where: { id: org.id } });
    invalidate(org.id);
  })
);

orgsRouter.get(
  "/:org/usage",
  handle(async (req) => {
    const org = (await accessOf(req.userId!)).org(req.params.org);
    const [monitors, members, teams, statusPages, emails] = await Promise.all([
      prismaClient.website.count({ where: { project: { team: { org_id: org.id } } } }),
      prismaClient.orgMember.count({ where: { org_id: org.id } }),
      prismaClient.team.count({ where: { org_id: org.id } }),
      prismaClient.statusPage.count({ where: { team: { org_id: org.id } } }),
      mailsToday(org.id),
    ]);
    return {
      monitors: { used: monitors, limit: MAX_SERVICES },
      members: { used: members, limit: MAX_MEMBERS },
      teams: { used: teams, limit: MAX_TEAMS },
      statusPages: { used: statusPages, limit: MAX_PAGES },
      emails: { used: emails, limit: orgMailLimit() },
    };
  })
);

orgsRouter.get(
  "/:org/export",
  handle(async (req) => {
    const org = (await accessOf(req.userId!)).org(req.params.org, "org.manage");
    const file = await exportOrganization(org.id);
    await audit(org.id, req.user, "organization.exported");
    return file;
  })
);

// Everyone in the organization, the teams they are in, and open invitations.
orgsRouter.get(
  "/:org/people",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const org = access.org(req.params.org);
    const manages = orgAllows(org.role, "org.manage");
    const led = access.teamsIn(org.id, "team.manage").map((team) => team.id);
    const visible = access.teamsIn(org.id).map((team) => team.id);

    const [members, teams, invitations] = await Promise.all([
      prismaClient.orgMember.findMany({
        where: { org_id: org.id },
        orderBy: { createdAt: "asc" },
        select: { role: true, createdAt: true, user: { select: { id: true, name: true, email: true, image: true } } },
      }),
      prismaClient.team.findMany({
        where: { id: { in: visible } },
        orderBy: { createdAt: "asc" },
        include: { members: { orderBy: { createdAt: "asc" }, select: { user_id: true, role: true } }, _count: { select: { projects: true, statusPages: true } } },
      }),
      prismaClient.invitation.findMany({
        where: { org_id: org.id, ...(manages ? {} : { team_id: { in: led } }) },
        orderBy: { createdAt: "desc" },
        include: { team: { select: { name: true } }, inviter: { select: { name: true, email: true } } },
      }),
    ]);

    return {
      me: req.userId,
      canManage: manages,
      canOwn: orgAllows(org.role, "org.own"),
      members: members.map((member) => ({
        id: member.user.id,
        name: member.user.name,
        email: member.user.email,
        image: member.user.image,
        role: member.role,
        joinedAt: member.createdAt.toISOString(),
      })),
      teams: teams.map((team) => ({
        id: team.id,
        name: team.name,
        canManage: led.includes(team.id),
        projects: team._count.projects,
        statusPages: team._count.statusPages,
        members: team.members.map((member) => ({ id: member.user_id, role: member.role })),
      })),
      invitations: invitations.map((invitation) => ({
        id: invitation.id,
        email: invitation.email,
        orgRole: invitation.orgRole,
        teamRole: invitation.teamRole,
        team: invitation.team?.name ?? null,
        invitedBy: invitation.inviter?.name ?? invitation.inviter?.email ?? null,
        sentAt: invitation.sentAt.toISOString(),
        expiresAt: invitation.expiresAt.toISOString(),
        // A lead sees an admin's invitation to their team, but it is not theirs to handle.
        canManage: access.mayInvite(org.id, invitation),
      })),
    };
  })
);

/**
 * Changes a role or removes someone while the organization's row is locked, so
 * two owners cannot each remove the other and leave none.
 */
async function changeMember(org: OrgAccess, targetId: string, next: OrgRole | null) {
  return prismaClient.$transaction(async (tx) => {
    await lockOrg(tx, org.id);
    const target = await tx.orgMember.findUnique({
      where: { org_id_user_id: { org_id: org.id, user_id: targetId } },
      include: { user: { select: { name: true, email: true } } },
    });
    if (!target) throw new HttpError(404, "That person is not in this organization");
    if ((target.role === "OWNER" || next === "OWNER") && !orgAllows(org.role, "org.own")) {
      throw new HttpError(403, "Only an owner can change who the owners are");
    }
    if (target.role === "OWNER" && next !== "OWNER") {
      const owners = await tx.orgMember.count({ where: { org_id: org.id, role: "OWNER" } });
      if (owners <= 1) throw new HttpError(409, "An organization needs an owner. Make someone else an owner first.");
    }
    if (next) {
      await tx.orgMember.update({ where: { org_id_user_id: { org_id: org.id, user_id: targetId } }, data: { role: next } });
    } else {
      await tx.teamMember.deleteMany({ where: { user_id: targetId, team: { org_id: org.id } } });
      await tx.orgMember.delete({ where: { org_id_user_id: { org_id: org.id, user_id: targetId } } });
    }
    return { ...target.user, withdrawn: await settle(tx, org.id, targetId) };
  });
}

/** Invitations that went with their sender's right to send them. */
async function auditWithdrawn(orgId: string, actor: Parameters<typeof audit>[1], emails: string[]) {
  for (const email of emails) await audit(orgId, actor, "invitation.revoked", email);
}

orgsRouter.patch(
  "/:org/members/:userId",
  handle(async (req) => {
    const org = (await accessOf(req.userId!)).org(req.params.org, "org.manage");
    const role = pick(req.body?.role, ORG_ROLES, "role");
    const user = await changeMember(org, req.params.userId as string, role);
    await audit(org.id, req.user, "member.role", `${user.name || user.email} is now ${ORG_ROLE_NAME[role]}`);
    await auditWithdrawn(org.id, req.user, user.withdrawn);
  })
);

// Removing someone, or leaving: everyone may remove themselves.
orgsRouter.delete(
  "/:org/members/:userId",
  handle(async (req) => {
    const leaving = req.params.userId === req.userId;
    const org = (await accessOf(req.userId!)).org(req.params.org, leaving ? "org.view" : "org.manage");
    const user = await changeMember(leaving ? { ...org, role: org.role } : org, req.params.userId as string, null);
    await dropTarget(org.id, { email: user.email, userId: req.params.userId as string });
    await audit(org.id, req.user, leaving ? "member.left" : "member.removed", user.name || user.email);
    await auditWithdrawn(org.id, req.user, user.withdrawn);
  })
);

orgsRouter.post(
  "/:org/teams",
  handle(async (req) => {
    const org = (await accessOf(req.userId!)).org(req.params.org, "org.manage");
    const { name } = valid(cleanName(req.body?.name, 40), "name");
    if ((await prismaClient.team.count({ where: { org_id: org.id } })) >= MAX_TEAMS) {
      throw new HttpError(400, `An organization can have up to ${MAX_TEAMS} teams`);
    }
    const team = await prismaClient.team.create({ data: { org_id: org.id, name } }).catch(nameTaken);
    await audit(org.id, req.user, "team.created", name);
    return { id: team!.id };
  }, 201)
);

const nameTaken = (error: any): never => {
  if (error?.code === "P2002") throw new HttpError(409, "There is already a team with that name", "name");
  throw error;
};

orgsRouter.patch(
  "/:org/teams/:teamId",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const team = access.team(req.params.teamId as string, "team.manage");
    const org = access.org(req.params.org);
    if (team.orgId !== org.id) throw new HttpError(404, "Team not found");
    const { name } = valid(cleanName(req.body?.name, 40), "name");
    await prismaClient.team.update({ where: { id: team.id }, data: { name } }).catch(nameTaken);
    await audit(org.id, req.user, "team.renamed", `${team.name} to ${name}`);
    invalidate(org.id);
  })
);

orgsRouter.delete(
  "/:org/teams/:teamId",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const org = access.org(req.params.org, "org.manage");
    const team = access.team(req.params.teamId as string, "team.view");
    if (team.orgId !== org.id) throw new HttpError(404, "Team not found");
    await prismaClient.$transaction(async (tx) => {
      await lockOrg(tx, org.id);
      const [teams, projects, pages] = await Promise.all([
        tx.team.count({ where: { org_id: org.id } }),
        tx.project.count({ where: { team_id: team.id } }),
        tx.statusPage.count({ where: { team_id: team.id } }),
      ]);
      if (teams <= 1) throw new HttpError(409, "An organization needs at least one team");
      // Deleting would take monitors and their history along unnoticed.
      if (projects + pages > 0) throw new HttpError(409, "Move or delete this team's projects and status pages first");
      await tx.team.delete({ where: { id: team.id } });
    });
    await audit(org.id, req.user, "team.deleted", team.name);
    invalidate(org.id);
  })
);

// Puts someone of the organization in a team, or changes their role there.
orgsRouter.put(
  "/:org/teams/:teamId/members/:userId",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const team = access.team(req.params.teamId as string, "team.manage");
    const org = access.org(req.params.org);
    if (team.orgId !== org.id) throw new HttpError(404, "Team not found");
    const role = pick(req.body?.role, TEAM_ROLES, "role");
    const userId = req.params.userId as string;
    const { user, withdrawn } = await prismaClient.$transaction(async (tx) => {
      await lockOrg(tx, org.id);
      const member = await tx.orgMember.findUnique({
        where: { org_id_user_id: { org_id: org.id, user_id: userId } },
        select: { user: { select: { name: true, email: true } } },
      });
      if (!member) throw new HttpError(404, "That person is not in this organization");
      await tx.teamMember.upsert({
        where: { team_id_user_id: { team_id: team.id, user_id: userId } },
        update: { role },
        create: { team_id: team.id, user_id: userId, role },
      });
      return { user: member.user, withdrawn: await settle(tx, org.id, userId) };
    });
    await audit(org.id, req.user, "team.member", `${user.name || user.email} is ${TEAM_ROLE_NAME[role]} in ${team.name}`);
    await auditWithdrawn(org.id, req.user, withdrawn);
  })
);

orgsRouter.delete(
  "/:org/teams/:teamId/members/:userId",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const leaving = req.params.userId === req.userId;
    const team = access.team(req.params.teamId as string, leaving ? "team.view" : "team.manage");
    const org = access.org(req.params.org);
    if (team.orgId !== org.id) throw new HttpError(404, "Team not found");
    const userId = req.params.userId as string;
    const withdrawn = await prismaClient.$transaction(async (tx) => {
      await lockOrg(tx, org.id);
      const { count } = await tx.teamMember.deleteMany({ where: { team_id: team.id, user_id: userId } });
      if (count === 0) throw new HttpError(404, "That person is not in this team");
      return settle(tx, org.id, userId);
    });
    const user = await prismaClient.user.findUnique({ where: { id: userId }, select: { name: true, email: true } });
    await audit(org.id, req.user, "team.member-removed", `${user?.name || user?.email || "Someone"} from ${team.name}`);
    await auditWithdrawn(org.id, req.user, withdrawn);
  })
);

/** Counts what was sent, not what is open, so revoking does not free a place. */
async function assertMaySend(orgId: string) {
  const sent = await prismaClient.auditEntry.count({
    where: { org_id: orgId, action: { in: ["invitation.sent", "invitation.resent"] }, createdAt: { gte: new Date(Date.now() - 86_400_000) } },
  });
  if (sent >= INVITES_PER_DAY) throw new HttpError(429, `Up to ${INVITES_PER_DAY} invitations can be sent in 24 hours`);
}

async function mailInvitation(orgId: string, input: { email: string; org: string; inviter: string; team: string | null; token: string }) {
  const content: MailContent = {
    preview: `${input.inviter} invited you to ${input.org}`,
    state: { label: "Invitation", tone: "up" },
    title: `Join ${input.org} on Avadhi`,
    lines: [
      `${input.inviter} invited you to ${input.team ? `the ${input.team} team of ${input.org}` : input.org}. Avadhi watches websites and APIs and tells the right people when one goes down.`,
      `Sign in with ${input.email} to accept. The link works for ${INVITE_DAYS} days.`,
    ],
    buttons: [{ label: "View invitation", url: `${webOrigin()}/invite/${input.token}` }],
    note: "If you did not expect this, ignore it and nothing happens.",
    footer: { why: `This was sent to ${input.email} because ${input.inviter} invited that address.`, links: [ABOUT_LINK()] },
  };
  if (!(await takeMail(orgId, false))) return null;
  return sendMail(input.email, `${input.inviter} invited you to ${input.org} on Avadhi`, mailText(content), mailHtml(content));
}

orgsRouter.post(
  "/:org/invitations",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const org = access.org(req.params.org);
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    if (email.length > 254 || !ADDRESS.test(email)) throw new HttpError(400, "Enter an email address", "email");

    const orgRole = pick(req.body?.orgRole ?? "MEMBER", ORG_ROLES, "orgRole");
    const teamRole = pick(req.body?.teamRole ?? "RESPONDER", TEAM_ROLES, "teamRole");
    const teamId = typeof req.body?.teamId === "string" && req.body.teamId ? req.body.teamId : null;
    const team = teamId ? access.team(teamId, "team.manage") : null;
    if (team && team.orgId !== org.id) throw new HttpError(404, "Team not found");
    // A lead invites members to their own team. Anything wider is an admin's.
    if ((!team || orgRole !== "MEMBER") && !orgAllows(org.role, "org.manage")) {
      throw new HttpError(403, "Only an admin can do this. You can invite members to a team you lead.");
    }
    if (orgRole === "OWNER" && !orgAllows(org.role, "org.own")) throw new HttpError(403, "Only an owner can invite an owner");

    const [already, people] = await Promise.all([
      prismaClient.orgMember.findFirst({ where: { org_id: org.id, user: { email: { equals: email, mode: "insensitive" } } }, select: { user_id: true } }),
      prismaClient.orgMember.count({ where: { org_id: org.id } }),
    ]);
    if (already) throw new HttpError(409, "They are already in this organization", "email");
    if (people >= MAX_MEMBERS) throw new HttpError(400, `An organization can have up to ${MAX_MEMBERS} people`);
    await assertMaySend(org.id);

    const token = newToken();
    const invitation = await prismaClient.invitation
      .create({
        data: {
          org_id: org.id,
          email,
          orgRole,
          team_id: team?.id ?? null,
          teamRole,
          tokenHash: hashToken(token),
          invited_by: req.userId!,
          expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000),
        },
      })
      .catch((error: any): never => {
        if (error?.code === "P2002") throw new HttpError(409, "They already have an invitation. You can send it again below.", "email");
        throw error;
      });
    await audit(org.id, req.user, "invitation.sent", email);
    const sent = await mailInvitation(org.id, { email, org: org.name, inviter: req.user.name || req.user.email, team: team?.name ?? null, token });
    return { id: invitation.id, mailed: Boolean(sent) };
  }, 201)
);

/** An open invitation this person may resend or revoke: one they could have sent themselves. */
async function invitationFor(req: Parameters<Parameters<typeof handle>[0]>[0]) {
  const access = await accessOf(req.userId!);
  const org = access.org(req.params.org);
  const invitation = await prismaClient.invitation.findFirst({
    where: { id: req.params.id as string, org_id: org.id },
    include: { team: { select: { name: true } } },
  });
  const seen = invitation && (orgAllows(org.role, "org.manage") || access.can(invitation.team_id, "team.manage"));
  if (!seen) throw new HttpError(404, "Invitation not found");
  if (!access.mayInvite(org.id, invitation)) throw new HttpError(403, invitation.orgRole === "OWNER" ? "Only an owner can do this" : "Only an admin can do this");
  return { org, invitation };
}

// A new link each time; the one sent before stops working. It now stands on
// the authority of whoever sent it again.
orgsRouter.post(
  "/:org/invitations/:id/resend",
  handle(async (req) => {
    const { org, invitation } = await invitationFor(req);
    if (Date.now() - invitation.sentAt.getTime() < 60_000) throw new HttpError(429, "It was sent a moment ago. Wait a minute.");
    await assertMaySend(org.id);
    const token = newToken();
    await prismaClient.invitation.update({
      where: { id: invitation.id },
      data: { tokenHash: hashToken(token), invited_by: req.userId!, sentAt: new Date(), expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000) },
    });
    await audit(org.id, req.user, "invitation.resent", invitation.email);
    const sent = await mailInvitation(org.id, {
      email: invitation.email,
      org: org.name,
      inviter: req.user.name || req.user.email,
      team: invitation.team?.name ?? null,
      token,
    });
    return { mailed: Boolean(sent) };
  })
);

orgsRouter.delete(
  "/:org/invitations/:id",
  handle(async (req) => {
    const { org, invitation } = await invitationFor(req);
    await prismaClient.invitation.delete({ where: { id: invitation.id } });
    await audit(org.id, req.user, "invitation.revoked", invitation.email);
  })
);

orgsRouter.get(
  "/:org/audit",
  handle(async (req) => {
    const org = (await accessOf(req.userId!)).org(req.params.org, "org.manage");
    const before = new Date(String(req.query.before ?? ""));
    const entries = await prismaClient.auditEntry.findMany({
      where: { org_id: org.id, ...(Number.isNaN(before.getTime()) ? {} : { createdAt: { lt: before } }) },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: { id: true, actor: true, action: true, target: true, createdAt: true },
    });
    return entries.map((entry) => ({ ...entry, createdAt: entry.createdAt.toISOString() }));
  })
);

export default orgsRouter;
