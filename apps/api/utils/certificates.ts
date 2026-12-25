import { prismaClient } from "store/client";
import { senderOf, tell } from "./escalation";
import { forgetMails } from "./mail-limit";
import { alertContext, policyFor, resolveStep, wholeTeam } from "./policy";

// Certificates that are about to expire. The checks note each one's date; here
// the first alert level is told 14, 7 and 1 days ahead, once each.

const DAY_MS = 86_400_000;
const WARN_DAYS = [1, 7, 14] as const;

export async function warnCertificates(now = new Date()) {
  await forgetMails();
  const first = new Date(now.getTime() + WARN_DAYS.at(-1)! * DAY_MS);
  // Renewed: the next one is warned about from the start.
  await prismaClient.website.updateMany({ where: { certWarned: { not: null }, certExpiresAt: { gt: first } }, data: { certWarned: null } });

  const near = await prismaClient.website.findMany({
    where: { certExpiresAt: { gt: now, lte: first }, pausedAt: null, project: { pausedAt: null } },
    select: { ...alertContext, certExpiresAt: true, certWarned: true },
  });
  for (const { certExpiresAt, certWarned, ...website } of near) {
    const left = certExpiresAt!.getTime() - now.getTime();
    const days = WARN_DAYS.find((entry) => left <= entry * DAY_MS)!;
    if (certWarned !== null && certWarned <= days) continue;
    const claimed = await prismaClient.website.updateMany({ where: { id: website.id, certWarned }, data: { certWarned: days } });
    const team = website.project?.team;
    if (claimed.count === 0 || !team) continue;

    const [level] = policyFor(website.project).steps;
    const named = level ? resolveStep(level, team) : [];
    const targets = named.length > 0 ? named : wholeTeam(team);
    const failed = await tell(team.organization.id, targets, {
      kind: "certificate",
      org: team.organization.slug,
      sender: senderOf(team),
      monitor: { id: website.id, name: website.name, url: website.url, project: website.project!.name },
      at: now,
      certExpiresAt: certExpiresAt!,
    });
    if (failed.length > 0) console.error(`Certificate warning for ${website.id}: ${failed.length} could not be told`);
    // It reached nobody: the next run tries again.
    if (failed.length > 0 && failed.length === targets.length) await prismaClient.website.updateMany({ where: { id: website.id, certWarned: days }, data: { certWarned } });
  }
}
