import { prismaClient } from "store/client";
import { monitorColumns, summarizeServices } from "store/metrics";

// An organization as one JSON file. Passwords, header values, channel
// addresses and signing keys stay out: whoever reads the file must not be able
// to use them. Neither are the links that acknowledge an incident in it.

const MAX_INCIDENTS = 5_000;

export async function exportOrganization(id: string) {
  const inOrg = { project: { team: { org_id: id } } };
  const [org, websites, incidents] = await Promise.all([
    prismaClient.organization.findUniqueOrThrow({
      where: { id },
      select: {
        name: true,
        slug: true,
        createdAt: true,
        members: { orderBy: { createdAt: "asc" }, select: { role: true, createdAt: true, user: { select: { id: true, name: true, email: true } } } },
        teams: {
          orderBy: { createdAt: "asc" },
          select: {
            id: true,
            name: true,
            repeats: true,
            repeatAfter: true,
            members: { select: { user_id: true, role: true } },
            channels: { select: { id: true, kind: true, name: true } },
            escalation: { orderBy: { position: "asc" }, select: { afterMinutes: true, emails: true, users: true, roles: true, channels: true } },
            projects: {
              orderBy: { createdAt: "asc" },
              select: {
                id: true,
                name: true,
                createdAt: true,
                pausedAt: true,
                repeats: true,
                repeatAfter: true,
                escalation: { orderBy: { position: "asc" }, select: { afterMinutes: true, emails: true, users: true, roles: true, channels: true } },
              },
            },
            statusPages: {
              orderBy: { createdAt: "asc" },
              select: { slug: true, title: true, description: true, services: { orderBy: { position: "asc" }, select: { website_id: true, label: true } } },
            },
          },
        },
      },
    }),
    prismaClient.website.findMany({
      where: inOrg,
      orderBy: { createdAt: "asc" },
      select: {
        ...monitorColumns,
        keyword: true,
        statuses: true,
        dnsType: true,
        dnsExpected: true,
        method: true,
        body: true,
        authUser: true,
        headerNames: true,
        timeoutSeconds: true,
        followRedirects: true,
        intervalSeconds: true,
        failuresToAlert: true,
        successesToClose: true,
      },
    }),
    prismaClient.incident.findMany({
      where: { test: false, Website: inOrg },
      orderBy: { startedAt: "desc" },
      take: MAX_INCIDENTS,
      select: {
        website_id: true,
        startedAt: true,
        acknowledgedAt: true,
        acknowledgedBy: true,
        resolvedAt: true,
        cause: true,
        status_code: true,
        events: { orderBy: { at: "asc" }, select: { at: true, kind: true, actor: true, text: true, level: true } },
      },
    }),
  ]);

  const summaries = new Map((await summarizeServices(websites)).map((summary) => [summary.id, summary]));
  const { members, teams, ...about } = org;
  return {
    exportedAt: new Date().toISOString(),
    organization: about,
    members: members.map(({ user, role, createdAt }) => ({ ...user, role, joinedAt: createdAt })),
    teams,
    monitors: websites.map((website) => ({
      id: website.id,
      name: website.name,
      projectId: website.project_id,
      type: website.type,
      target: website.url,
      keyword: website.keyword,
      statuses: website.statuses,
      dnsType: website.dnsType,
      dnsExpected: website.dnsExpected,
      method: website.method,
      body: website.body,
      authUser: website.authUser,
      headers: website.headerNames,
      timeoutSeconds: website.timeoutSeconds,
      followRedirects: website.followRedirects,
      intervalSeconds: website.intervalSeconds,
      failuresToAlert: website.failuresToAlert,
      successesToClose: website.successesToClose,
      createdAt: website.createdAt,
      pausedAt: website.pausedAt,
      /** Checks a day, for the last 90 days. */
      days: summaries.get(website.id)?.days ?? [],
    })),
    incidents,
  };
}
