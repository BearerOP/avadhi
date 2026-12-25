import { MAX_MEMBERS } from "../../utils/limits";
import { Router } from "express";
import { prismaClient } from "store/client";
import { nextAuthSessionAuth } from "../../middlewares/nextauth";
import { accessOf } from "../../utils/access";
import { HttpError, handle } from "../../utils/http";
import { audit, hashToken, lockOrg } from "../../utils/orgs";

// The invited person's side. The link shows who invited them to what; taking
// the place needs an account with the very address the invitation went to.
const invitationsRouter = Router();

async function open(token: string) {
  const invitation = await prismaClient.invitation.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { organization: true, team: { select: { name: true } }, inviter: { select: { name: true, email: true } } },
  });
  if (!invitation) throw new HttpError(404, "This invitation was withdrawn, replaced by a newer one, or already used");
  if (invitation.expiresAt < new Date()) throw new HttpError(410, "This invitation has expired. Ask for a new one.");
  return invitation;
}

invitationsRouter.get(
  "/:token",
  handle(async (req) => {
    const invitation = await open(req.params.token as string);
    return {
      organization: invitation.organization.name,
      team: invitation.team?.name ?? null,
      invitedBy: invitation.inviter?.name ?? invitation.inviter?.email ?? null,
      email: invitation.email,
      orgRole: invitation.orgRole,
      teamRole: invitation.teamRole,
      expiresAt: invitation.expiresAt.toISOString(),
    };
  })
);

invitationsRouter.post(
  "/:token/accept",
  nextAuthSessionAuth,
  handle(async (req) => {
    const invitation = await open(req.params.token as string);
    if (String(req.user.email).toLowerCase() !== invitation.email) {
      throw new HttpError(403, `This invitation is for ${invitation.email}. Sign in with that address to accept it.`);
    }
    await prismaClient.$transaction(async (tx) => {
      await lockOrg(tx, invitation.org_id);
      // Deleting it is what takes the place, so a link works once.
      const { count } = await tx.invitation.deleteMany({ where: { id: invitation.id, tokenHash: invitation.tokenHash } });
      if (count === 0) throw new HttpError(404, "This invitation was already used");
      // Whoever sent it must still be allowed to. With their account gone nobody
      // vouches for it, which is too little to make an owner or admin.
      const stands = invitation.invited_by ? (await accessOf(invitation.invited_by, tx)).mayInvite(invitation.org_id, invitation) : invitation.orgRole === "MEMBER";
      if (!stands) throw new HttpError(410, "Whoever sent this invitation can no longer invite you. Ask for a new one.");
      const people = await tx.orgMember.count({ where: { org_id: invitation.org_id, user_id: { not: req.userId! } } });
      if (people >= MAX_MEMBERS) throw new HttpError(409, `This organization is full: it can have up to ${MAX_MEMBERS} people`);
      await tx.orgMember.upsert({
        where: { org_id_user_id: { org_id: invitation.org_id, user_id: req.userId! } },
        update: {},
        create: { org_id: invitation.org_id, user_id: req.userId!, role: invitation.orgRole },
      });
      if (invitation.team_id) {
        await tx.teamMember.upsert({
          where: { team_id_user_id: { team_id: invitation.team_id, user_id: req.userId! } },
          update: {},
          create: { team_id: invitation.team_id, user_id: req.userId!, role: invitation.teamRole },
        });
      }
    });
    await audit(invitation.org_id, req.user, "invitation.accepted", invitation.team?.name ?? "");
    return { org: invitation.organization.slug };
  })
);

export default invitationsRouter;
