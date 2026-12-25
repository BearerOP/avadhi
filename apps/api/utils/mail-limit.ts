import { prismaClient } from "store/client";

// Emails a day. The mail account behind Avadhi (Gmail) sends 500 a day for
// everyone together, so an organization has a share, and news that can wait
// stops before the share is used up: an outage still gets through.
const read = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
};
export const orgMailLimit = () => read("MAILS_PER_ORG_A_DAY", 200);
const totalMailLimit = () => read("MAILS_A_DAY", 450);
const KEPT_FOR_OUTAGES = 0.2;

const today = () => new Date(new Date().toISOString().slice(0, 10));

/**
 * Takes one email out of today's share, or answers false when there is none
 * left. Counted before it is sent, so many at once cannot go over.
 */
export const takeMail = (orgId: string, urgent: boolean): Promise<boolean> =>
  take(orgId, urgent).catch((error) => {
    // An alert is not held back because it could not be counted.
    console.error("Counting an email failed:", error);
    return true;
  });

async function take(orgId: string, urgent: boolean): Promise<boolean> {
  const room = urgent ? 1 : 1 - KEPT_FOR_OUTAGES;
  const day = today();
  const { _sum } = await prismaClient.mailCount.aggregate({ where: { day }, _sum: { sent: true } });
  if ((_sum.sent ?? 0) >= Math.floor(totalMailLimit() * room)) return false;
  const limit = Math.floor(orgMailLimit() * room);
  if (limit < 1) return false;
  const taken = await prismaClient.$executeRaw`
    INSERT INTO "MailCount" ("org_id", "day", "sent") VALUES (${orgId}, ${day}::date, 1)
    ON CONFLICT ("org_id", "day") DO UPDATE SET "sent" = "MailCount"."sent" + 1 WHERE "MailCount"."sent" < ${limit}
  `;
  return taken > 0;
}

/** Puts one back that could not be sent, so trying again for hours does not use up the day. */
export const returnMail = (orgId: string) =>
  prismaClient.mailCount
    .updateMany({ where: { org_id: orgId, day: today(), sent: { gt: 0 } }, data: { sent: { decrement: 1 } } })
    .catch((error) => console.error("Uncounting an email failed:", error));

export async function mailsToday(orgId: string) {
  const row = await prismaClient.mailCount.findUnique({ where: { org_id_day: { org_id: orgId, day: today() } } });
  return row?.sent ?? 0;
}

/** Old days are of no use. */
export const forgetMails = () => prismaClient.mailCount.deleteMany({ where: { day: { lt: new Date(today().getTime() - 7 * 86_400_000) } } });
