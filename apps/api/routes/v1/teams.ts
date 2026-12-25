import { randomUUID } from "node:crypto";
import { canStoreSecrets } from "checker/secrets";
import { Router } from "express";
import { prismaClient, type ChannelKind } from "store/client";
import { nextAuthSessionAuth } from "../../middlewares/nextauth";
import { accessOf } from "../../utils/access";
import { webOrigin } from "../../utils/alert-messages";
import { CHANNEL_KINDS, newSigningKey, postTo, readAddress, sealChannel } from "../../utils/channels";
import { HttpError, handle, valid } from "../../utils/http";
import { audit } from "../../utils/orgs";
import { DEFAULT_POLICY, describeLevels, dropTarget, readPolicy, savePolicy, savedPolicy, teamContext, type TeamContext } from "../../utils/policy";
import { cleanName } from "../../utils/validate";

// How a team is alerted: its levels and its channels.

const teamsRouter = Router();
teamsRouter.use(nextAuthSessionAuth);

const MAX_CHANNELS = 10;

export const readTeam = (id: string) => prismaClient.team.findUniqueOrThrow({ where: { id }, select: teamContext });

/** Who and what a level can name, for the form that edits levels. */
export const choicesOf = (team: TeamContext) => {
  const inTeam = new Map(team.members.map((member) => [member.user.id, member.role]));
  return {
    people: team.organization.members
      // An admin outside the team can see it, so can be told about it.
      .filter((member) => inTeam.has(member.user.id) || member.role !== "MEMBER")
      .map(({ user }) => ({ id: user.id, name: user.name || user.email, email: user.email, role: inTeam.get(user.id) ?? null })),
    channels: team.channels,
  };
};

teamsRouter.get(
  "/:id/alerts",
  handle(async (req) => {
    const access = await accessOf(req.userId!);
    const { id, name } = access.team(req.params.id as string, "team.view");
    const [team, monitor] = await Promise.all([
      readTeam(id),
      // What a test of these levels is sent about: a monitor that uses them.
      prismaClient.website.findFirst({ where: { project: { team_id: id, escalation: { none: {} } } }, orderBy: { createdAt: "asc" }, select: { id: true, name: true } }),
    ]);
    const saved = savedPolicy(team);
    return {
      team: { id, name },
      canEdit: access.can(id, "team.operate"),
      canAddChannels: canStoreSecrets(),
      custom: saved !== null,
      policy: saved ?? DEFAULT_POLICY,
      levels: describeLevels(saved ?? DEFAULT_POLICY, team),
      ...choicesOf(team),
      monitor,
    };
  })
);

teamsRouter.put(
  "/:id/alerts",
  handle(async (req) => {
    const { id, name, orgId } = (await accessOf(req.userId!)).team(req.params.id as string, "team.operate");
    const policy = readPolicy(req.body, await readTeam(id));
    await savePolicy({ team_id: id }, policy);
    await audit(orgId, req.user, "alerts.changed", name);
  })
);

teamsRouter.post(
  "/:id/channels",
  handle(async (req) => {
    const team = (await accessOf(req.userId!)).team(req.params.id as string, "team.operate");
    const kind = req.body?.kind as ChannelKind;
    if (!CHANNEL_KINDS.includes(kind)) throw new HttpError(400, "Choose Slack, Discord or a webhook", "kind");
    const { name } = valid(cleanName(req.body?.name, 40), "name");
    const address = readAddress(kind, req.body?.url);
    if (!canStoreSecrets()) throw new HttpError(503, "Channels cannot be stored yet: the server has no SECRETS_KEY");
    if ((await prismaClient.channel.count({ where: { team_id: team.id } })) >= MAX_CHANNELS) throw new HttpError(400, `A team can have up to ${MAX_CHANNELS} channels`);

    const id = randomUUID();
    const secret = kind === "WEBHOOK" ? newSigningKey() : null;
    await prismaClient.channel.create({ data: { id, team_id: team.id, kind, name, ...sealChannel(id, address, secret) } });
    await audit(team.orgId, req.user, "channel.added", `${name} in ${team.name}`);
    // The only time the key is given out.
    return { id, secret };
  }, 201)
);

/** A channel of a team this person may change. */
async function channelFor(req: Parameters<Parameters<typeof handle>[0]>[0]) {
  const team = (await accessOf(req.userId!)).team(req.params.id as string, "team.operate");
  const channel = await prismaClient.channel.findFirst({ where: { id: req.params.channelId as string, team_id: team.id }, select: { id: true, name: true } });
  if (!channel) throw new HttpError(404, "Channel not found");
  return { team, channel };
}

teamsRouter.delete(
  "/:id/channels/:channelId",
  handle(async (req) => {
    const { team, channel } = await channelFor(req);
    await prismaClient.channel.delete({ where: { id: channel.id } });
    await dropTarget(team.orgId, { channelId: channel.id });
    await audit(team.orgId, req.user, "channel.removed", `${channel.name} from ${team.name}`);
  })
);

const lastTests = new Map<string, number>();

teamsRouter.post(
  "/:id/channels/:channelId/test",
  handle(async (req) => {
    const { team, channel } = await channelFor(req);
    if (Date.now() - (lastTests.get(channel.id) ?? 0) < 5_000) throw new HttpError(429, "A message was sent a moment ago. Wait a few seconds.");
    if (lastTests.size > 1000) lastTests.clear();
    lastTests.set(channel.id, Date.now());
    const at = new Date().toISOString();
    const problem = await postTo(channel.id, {
      tone: "neutral",
      title: "Avadhi can post here",
      lines: [`Alerts of the ${team.name} team arrive like this.`],
      links: [{ label: "Open Avadhi", url: webOrigin() }],
      event: { event: "channel.test", at, team: team.name },
    });
    return { problem };
  })
);

export default teamsRouter;
