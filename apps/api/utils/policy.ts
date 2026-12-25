import type { Prisma } from "store/client";
import { prismaClient } from "store/client";
import type { TeamRole } from "./access";
import { HttpError } from "./http";

// Alert levels: who is told about an incident, and after how long. A team has
// one set for all its projects and a project may have its own. A level names
// people, roles, typed addresses and channels; who that is gets worked out at
// the moment of sending, so a new responder is told without editing anything.

export const MAX_STEPS = 5;
export const MAX_TARGETS = 10;
export const MAX_WAIT_MINUTES = 24 * 60;
const MAX_REPEATS = 3;
/** One level never mails more people than this. */
const MAX_PEOPLE = 20;
const ROLES: readonly TeamRole[] = ["LEAD", "RESPONDER", "VIEWER"];

export const ADDRESS = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

export interface Step {
  afterMinutes: number;
  emails: string[];
  users: string[];
  roles: TeamRole[];
  channels: string[];
}

export interface Policy {
  steps: Step[];
  /** How often the levels start again when nobody acknowledges. */
  repeats: number;
  /** Minutes from the last level to the first one of the next round. */
  repeatAfter: number;
}

/** What a team without levels of its own does. */
export const DEFAULT_POLICY: Policy = {
  steps: [{ afterMinutes: 0, emails: [], users: [], roles: ["LEAD", "RESPONDER"], channels: [] }],
  repeats: 0,
  repeatAfter: 30,
};

const person = { select: { id: true, name: true, email: true } } as const;
const policyColumns = { escalation: { orderBy: { position: "asc" } }, repeats: true, repeatAfter: true } as const;

export const teamContext = {
  id: true,
  name: true,
  ...policyColumns,
  members: { orderBy: { createdAt: "asc" }, select: { role: true, user: person } },
  channels: { orderBy: { createdAt: "asc" }, select: { id: true, kind: true, name: true, problem: true } },
  organization: { select: { id: true, slug: true, name: true, members: { orderBy: { createdAt: "asc" }, select: { role: true, user: person } } } },
} satisfies Prisma.TeamSelect;

/** What is read of a monitor to know who hears about it. */
export const alertContext = {
  id: true,
  name: true,
  url: true,
  pausedAt: true,
  project: { select: { id: true, name: true, pausedAt: true, ...policyColumns, team: { select: teamContext } } },
} satisfies Prisma.WebsiteSelect;

export type TeamContext = Prisma.TeamGetPayload<{ select: typeof teamContext }>;
export type AlertContext = Prisma.WebsiteGetPayload<{ select: typeof alertContext }>;
type Saved = Pick<TeamContext, "escalation" | "repeats" | "repeatAfter">;

/** The levels saved for a team or project; null when it has none of its own. */
export function savedPolicy(owner: Saved | null | undefined): Policy | null {
  if (!owner?.escalation.length) return null;
  return {
    steps: owner.escalation.map(({ afterMinutes, emails, users, roles, channels }) => ({ afterMinutes, emails, users, roles, channels })),
    repeats: owner.repeats,
    repeatAfter: owner.repeatAfter,
  };
}

export const policyFor = (project: AlertContext["project"]): Policy => savedPolicy(project) ?? savedPolicy(project?.team) ?? DEFAULT_POLICY;

/** The levels an incident climbs: the ones it opened with, or today's for one from before they were kept. */
export const policyOf = (incident: { policy: Prisma.JsonValue }, project: AlertContext["project"]): Policy => (incident.policy as unknown as Policy | null) ?? policyFor(project);

/**
 * The levels as an incident keeps them. A typed address of someone who can see
 * the team is kept as that person, so it ends with their place in it; the
 * addresses that are left are from outside and stay good.
 */
export function policyToKeep(project: AlertContext["project"]): Policy {
  const policy = policyFor(project);
  const people = project?.team ? canSee(project.team) : [];
  const steps = policy.steps.map((step) => {
    const typed = people.filter((member) => step.emails.includes(member.user.email.toLowerCase())).map((member) => member.user);
    const known = typed.map((user) => user.email.toLowerCase());
    return { ...step, users: [...new Set([...step.users, ...typed.map((user) => user.id)])], emails: step.emails.filter((email) => !known.includes(email)) };
  });
  return { ...policy, steps };
}

export interface Level extends Step {
  /** Counts on through the rounds, so it only ever rises during an incident. */
  level: number;
  /** 1 the first time through the levels. */
  round: number;
}

/** Every level an incident can climb, repeats included. */
export function levelsOf({ steps, repeats, repeatAfter }: Policy): Level[] {
  const length = (steps.at(-1)?.afterMinutes ?? 0) + repeatAfter;
  return Array.from({ length: repeats + 1 }, (_, round) =>
    steps.map((step, index) => ({ ...step, round: round + 1, level: round * steps.length + index + 1, afterMinutes: round * length + step.afterMinutes }))
  ).flat();
}

export type Target =
  | { kind: "person"; email: string; name: string; member: boolean }
  | { kind: "channel"; id: string; name: string };

const asPerson = (user: { name: string | null; email: string }): Target => ({ kind: "person", email: user.email.toLowerCase(), name: user.name || user.email, member: true });

/** Each person and channel once, and not too many people. */
function unique(targets: Target[]): Target[] {
  const seen = new Map<string, Target>();
  for (const target of targets) {
    const key = target.kind === "person" ? target.email : target.id;
    if (!seen.has(key)) seen.set(key, target);
  }
  const all = [...seen.values()];
  return [...all.filter((target) => target.kind === "person").slice(0, MAX_PEOPLE), ...all.filter((target) => target.kind === "channel")];
}

/** Who can see a team: its members, and whoever runs the organization. Only they can be named on a level. */
export const canSee = (team: TeamContext) => team.organization.members.filter((member) => member.role !== "MEMBER" || team.members.some((entry) => entry.user.id === member.user.id));

/** Whoever was told, and has left the team or was removed from it since. */
export function isGone(row: { email: string | null; channel_id: string | null }, incident: { policy: Prisma.JsonValue; Website: Pick<AlertContext, "project"> }): boolean {
  // From before levels were kept: who came from outside is not known.
  if (incident.policy === null) return false;
  const { project } = incident.Website;
  if (!row.email) return !project?.team?.channels.some((channel) => channel.id === row.channel_id);
  if (policyOf(incident, project).steps.some((step) => step.emails.includes(row.email!))) return false;
  return !project?.team || !canSee(project.team).some((member) => member.user.email.toLowerCase() === row.email);
}

/** Who a level is, right now. People and channels that are gone are left out. */
export function resolveStep(step: Step, team: TeamContext | null | undefined): Target[] {
  const people = team ? canSee(team) : [];
  return unique([
    ...step.users.flatMap((id) => people.filter((member) => member.user.id === id).map((member) => asPerson(member.user))),
    ...(team?.members ?? []).filter((member) => step.roles.includes(member.role)).map((member) => asPerson(member.user)),
    ...step.emails.map((email): Target => {
      const known = people.find((member) => member.user.email.toLowerCase() === email);
      return known ? asPerson(known.user) : { kind: "person", email, name: email, member: false };
    }),
    ...(team?.channels ?? []).filter((channel) => step.channels.includes(channel.id)).map((channel): Target => ({ kind: "channel", id: channel.id, name: channel.name })),
  ]);
}

/** Everyone in the team, or the organization's owners when it is empty. */
export function wholeTeam(team: TeamContext | null | undefined): Target[] {
  const owners = (team?.organization.members ?? []).filter((member) => member.role === "OWNER");
  return unique((team?.members.length ? team.members : owners).map((member) => asPerson(member.user)));
}

/** Whoever runs the organization, for when nobody in the team can take it. */
export const managers = (team: TeamContext | null | undefined): Target[] =>
  unique((team?.organization.members ?? []).filter((member) => member.role !== "MEMBER").map((member) => asPerson(member.user)));

/** The levels as a person reads them: when, and who by name. */
export const describeLevels = (policy: Policy, team: TeamContext | null | undefined) => {
  const levels = policy.steps.map((step) => ({ afterMinutes: step.afterMinutes, who: resolveStep(step, team) }));
  if (levels.every((level) => level.who.length === 0)) levels.splice(0, levels.length, { afterMinutes: 0, who: wholeTeam(team) });
  return levels.map(({ afterMinutes, who }) => ({
    afterMinutes,
    who: who.map((target) => ({ name: target.name, channel: target.kind === "channel" })),
  }));
};

const list = (value: unknown) => (Array.isArray(value) ? [...new Set(value.map((entry) => String(entry).trim()).filter(Boolean))] : []);

/** Checks levels as a form sends them. No levels at all is a valid answer. */
export function readPolicy(input: any, team: TeamContext): Policy {
  const steps: unknown = input?.steps;
  if (!Array.isArray(steps)) throw new HttpError(400, "Send the levels as a list");
  if (steps.length > MAX_STEPS) throw new HttpError(400, `Use at most ${MAX_STEPS} levels`);

  const repeats = Number(input.repeats ?? 0);
  const repeatAfter = Number(input.repeatAfter ?? 30);
  if (!Number.isInteger(repeats) || repeats < 0 || repeats > MAX_REPEATS) throw new HttpError(400, `The levels can start again up to ${MAX_REPEATS} times`);
  if (!Number.isInteger(repeatAfter) || repeatAfter < 5 || repeatAfter > MAX_WAIT_MINUTES) throw new HttpError(400, "The wait before starting again must be between 5 minutes and a day");

  const people = canSee(team);
  let previous = -1;
  const cleaned = steps.map((entry: any, index): Step => {
    const level = `Level ${index + 1}`;
    const afterMinutes = index === 0 ? 0 : Number(entry?.afterMinutes);
    if (!Number.isInteger(afterMinutes) || afterMinutes < 0 || afterMinutes > MAX_WAIT_MINUTES) throw new HttpError(400, `${level}: the wait must be between 0 and ${MAX_WAIT_MINUTES} minutes`);
    if (afterMinutes <= previous) throw new HttpError(400, `${level} must wait longer than level ${index}`);
    previous = afterMinutes;

    const step: Step = {
      afterMinutes,
      emails: [...new Set(list(entry?.emails).map((email) => email.toLowerCase()))],
      users: list(entry?.users),
      roles: list(entry?.roles) as TeamRole[],
      channels: list(entry?.channels),
    };
    const count = step.emails.length + step.users.length + step.roles.length + step.channels.length;
    if (count === 0) throw new HttpError(400, `${level} has nobody to tell`);
    if (count > MAX_TARGETS) throw new HttpError(400, `${level}: choose at most ${MAX_TARGETS}`);
    const bad = step.emails.find((email) => email.length > 254 || !ADDRESS.test(email));
    if (bad) throw new HttpError(400, `${level}: "${bad.slice(0, 60)}" is not an email address`);
    if (step.roles.some((role) => !ROLES.includes(role))) throw new HttpError(400, `${level}: choose a role from the list`);
    if (step.users.some((id) => !people.some((member) => member.user.id === id))) throw new HttpError(400, `${level}: someone is not in this team any more`);
    if (step.channels.some((id) => !team.channels.some((channel) => channel.id === id))) throw new HttpError(400, `${level}: a channel was removed. Choose another.`);
    return step;
  });
  return { steps: cleaned, repeats, repeatAfter };
}

type Owner = { project_id: string } | { team_id: string };

export async function savePolicy(owner: Owner, policy: Policy) {
  const { repeats, repeatAfter } = policy;
  await prismaClient.$transaction([
    prismaClient.escalationStep.deleteMany({ where: owner }),
    prismaClient.escalationStep.createMany({ data: policy.steps.map((step, index) => ({ ...owner, position: index + 1, ...step })) }),
    "project_id" in owner
      ? prismaClient.project.update({ where: { id: owner.project_id }, data: { repeats, repeatAfter }, select: { id: true } })
      : prismaClient.team.update({ where: { id: owner.team_id }, data: { repeats, repeatAfter }, select: { id: true } }),
  ]);
}

/** Takes someone, or a channel, out of every level they are on. A level left empty goes. */
export async function dropTarget(orgId: string, gone: { email?: string; userId?: string; channelId?: string }) {
  const { email = "", userId = "", channelId = "" } = gone;
  const holds = { OR: [{ emails: { has: email.toLowerCase() } }, { users: { has: userId } }, { channels: { has: channelId } }] };
  const mine = { OR: [{ team: { org_id: orgId } }, { project: { team: { org_id: orgId } } }] };
  const affected = await prismaClient.escalationStep.findMany({ where: { AND: [holds, mine] }, select: { project_id: true, team_id: true } });
  const owners = new Map(affected.map((step) => [step.project_id ?? step.team_id, step.project_id ? { project_id: step.project_id } : { team_id: step.team_id! }]));

  for (const owner of owners.values()) {
    const steps = await prismaClient.escalationStep.findMany({ where: owner, orderBy: { position: "asc" } });
    const left = steps
      .map(({ afterMinutes, emails, users, roles, channels }) => ({
        afterMinutes,
        emails: emails.filter((entry) => entry !== email.toLowerCase()),
        users: users.filter((entry) => entry !== userId),
        roles,
        channels: channels.filter((entry) => entry !== channelId),
      }))
      .filter((step) => step.emails.length + step.users.length + step.roles.length + step.channels.length > 0)
      // Whoever is first now is told at once.
      .map((step, index) => ({ ...owner, position: index + 1, ...step, afterMinutes: index === 0 ? 0 : step.afterMinutes }));
    await prismaClient.$transaction([prismaClient.escalationStep.deleteMany({ where: owner }), prismaClient.escalationStep.createMany({ data: left })]);
  }
}
