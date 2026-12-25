import { prismaClient, type Prisma } from "store/client";
import { HttpError } from "./http";

// Who may do what. Every route asks here; no other file compares roles.
//
// An organization role covers the whole organization: an OWNER or ADMIN may do
// in every team what its lead may. A MEMBER only has the teams they are in.
// What someone may not see does not exist for them, so it answers 404; what
// they see but may not do answers 403.

export type OrgRole = "OWNER" | "ADMIN" | "MEMBER";
export type TeamRole = "LEAD" | "RESPONDER" | "VIEWER";

export type OrgAction =
  /** Delete the organization, make or unmake owners. */
  | "org.own"
  /** Its name, its teams, its members and every role below owner. */
  | "org.manage"
  /** Know that it exists and who is in it. */
  | "org.view";

export type TeamAction =
  /** Invite to the team, change its members' roles. */
  | "team.manage"
  /** Monitors, alerts, status pages, incidents. */
  | "team.operate"
  | "team.view";

const ORG_RULES: Record<OrgRole, readonly OrgAction[]> = {
  OWNER: ["org.own", "org.manage", "org.view"],
  ADMIN: ["org.manage", "org.view"],
  MEMBER: ["org.view"],
};

const TEAM_RULES: Record<TeamRole, readonly TeamAction[]> = {
  LEAD: ["team.manage", "team.operate", "team.view"],
  RESPONDER: ["team.operate", "team.view"],
  VIEWER: ["team.view"],
};

export const orgAllows = (role: OrgRole | null, action: OrgAction) => role !== null && ORG_RULES[role].includes(action);

export const teamAllows = (orgRole: OrgRole | null, teamRole: TeamRole | null, action: TeamAction) =>
  orgRole !== null && (orgAllows(orgRole, "org.manage") || (teamRole !== null && TEAM_RULES[teamRole].includes(action)));

export interface OrgAccess {
  id: string;
  name: string;
  slug: string;
  role: OrgRole;
}

export interface TeamAccess {
  id: string;
  name: string;
  orgId: string;
  /** null for an owner or admin who is not in the team. */
  role: TeamRole | null;
}

/** What one person can reach. Read afresh for every request, so a removal holds at once. */
export class Access {
  constructor(
    readonly userId: string,
    readonly orgs: OrgAccess[],
    /** Only the teams this person may see. */
    readonly teams: TeamAccess[]
  ) {}

  /** The organization with this address, or the oldest one when none is named. */
  org(slug: unknown, action: OrgAction = "org.view"): OrgAccess {
    const org = typeof slug === "string" && slug ? this.orgs.find((entry) => entry.slug === slug) : this.orgs[0];
    if (!org) throw new HttpError(404, "Organization not found");
    if (!orgAllows(org.role, action)) throw new HttpError(403, "Your role does not allow this");
    return org;
  }

  can(teamId: string | null | undefined, action: TeamAction): boolean {
    const team = this.teams.find((entry) => entry.id === teamId);
    if (!team) return false;
    return teamAllows(this.orgs.find((org) => org.id === team.orgId)?.role ?? null, team.role, action);
  }

  /** Refuses unless this person may do that to the team. */
  team(teamId: string | null | undefined, action: TeamAction, what = "Team"): TeamAccess {
    const team = this.teams.find((entry) => entry.id === teamId);
    if (!team) throw new HttpError(404, `${what} not found`);
    if (!this.can(team.id, action)) throw new HttpError(403, "Your role in this team does not allow this");
    return team;
  }

  /** Teams of one organization in which this person may do that. */
  teamsIn(orgId: string, action: TeamAction = "team.view"): TeamAccess[] {
    return this.teams.filter((team) => team.orgId === orgId && this.can(team.id, action));
  }

  /** Whether this person may give out this place: an owner's by owners, one in a team by its leads, the rest by admins. */
  mayInvite(orgId: string, place: { orgRole: OrgRole; team_id: string | null }): boolean {
    const role = this.orgs.find((org) => org.id === orgId)?.role ?? null;
    if (place.orgRole === "OWNER") return orgAllows(role, "org.own");
    return orgAllows(role, "org.manage") || (place.orgRole === "MEMBER" && this.can(place.team_id, "team.manage"));
  }

  teamIds(action: TeamAction = "team.view"): string[] {
    return this.teams.filter((team) => this.can(team.id, action)).map((team) => team.id);
  }
}

export async function accessOf(userId: string, db: Prisma.TransactionClient = prismaClient): Promise<Access> {
  const memberships = await db.orgMember.findMany({
    where: { user_id: userId },
    orderBy: { createdAt: "asc" },
    include: {
      organization: {
        include: { teams: { orderBy: { createdAt: "asc" }, include: { members: { where: { user_id: userId }, select: { role: true } } } } },
      },
    },
  });
  const orgs: OrgAccess[] = [];
  const teams: TeamAccess[] = [];
  for (const { role, organization } of memberships) {
    orgs.push({ id: organization.id, name: organization.name, slug: organization.slug, role });
    for (const team of organization.teams) {
      const teamRole = team.members[0]?.role ?? null;
      if (!teamAllows(role, teamRole, "team.view")) continue;
      teams.push({ id: team.id, name: team.name, orgId: organization.id, role: teamRole });
    }
  }
  return new Access(userId, orgs, teams);
}

/** A monitor the person may do that to, with the team that owns it. */
export async function websiteFor(access: Access, id: string, action: TeamAction) {
  const website = await prismaClient.website.findUnique({
    where: { id },
    include: { project: { select: { team_id: true } } },
  });
  const team = access.team(website?.project?.team_id, action, "Monitor");
  const { project: _project, ...row } = website!;
  return { website: row, team };
}

export async function projectFor(access: Access, id: string, action: TeamAction) {
  const project = await prismaClient.project.findUnique({ where: { id } });
  const team = access.team(project?.team_id, action, "Project");
  return { project: project!, team };
}
