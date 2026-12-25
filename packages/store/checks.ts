// How checks are stored: each one as it is (WebsiteTick) for 8 days, and added
// up by the hour (HourlyStat) for 90. Everything longer than a week is read
// from the hours, so a year of monitoring does not need a year of rows.
//
// While it is not yet sure that something changed, a check is repeated early.
// Such a check says nothing about the time in between, and counted like the
// others it would make a short outage look long. It is stored as it is, marked
// `recheck`, and left out of every sum.
//
// Times go in as `::timestamp` in UTC, as everywhere in this package.

import { Prisma } from "./generated/prisma";
import { prismaClient } from "./index";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export const RAW_DAYS = 8;
/** A day more than is shown, so the oldest day of a chart is whole. */
const HOURLY_DAYS = 91;
/** How soon a check is repeated while it is not yet sure that something changed. */
const RECHECK_MS = 30_000;
/**
 * After this long, a check that was queued and not begun, or begun and not
 * finished, counts as lost. One that is begun takes 30 seconds at most, however
 * often it is redirected, and a moment to read and store. Waiting for its turn
 * may take longer: then it is queued again, and only the later one can begin.
 */
export const LOST_AFTER_MS = 2 * 60_000;

/** Upper bounds of the response-time buckets, in ms; the last one is open. */
export const HISTOGRAM_BOUNDS = [50, 100, 150, 200, 300, 400, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000];
const BOUNDS = Prisma.raw(`ARRAY[${HISTOGRAM_BOUNDS.join(", ")}]`);
const BUCKETS = HISTOGRAM_BOUNDS.length + 1;

const utc = (date: Date) => date.toISOString();
const hourOf = (date: Date) => new Date(Math.floor(date.getTime() / HOUR_MS) * HOUR_MS);

/**
 * A percentile from bucket counts: found to within its bucket, then placed
 * inside it as if the checks there were spread evenly.
 */
export function percentileOf(histogram: number[], fraction: number, min: number | null, max: number | null): number | null {
  const total = histogram.reduce((sum, count) => sum + count, 0);
  if (total === 0) return null;
  const rank = fraction * total;
  let before = 0;
  for (const [index, count] of histogram.entries()) {
    if (count > 0 && before + count >= rank) {
      const low = Math.max(index === 0 ? 0 : HISTOGRAM_BOUNDS[index - 1]!, min ?? 0);
      const high = Math.min(HISTOGRAM_BOUNDS[index] ?? Infinity, max ?? Infinity);
      return Math.round(Number.isFinite(high) ? low + ((rank - before) / count) * Math.max(0, high - low) : low);
    }
    before += count;
  }
  return max;
}

export interface CheckToStore {
  websiteId: string;
  regionId: string;
  at: Date;
  up: boolean;
  ms: number;
  statusCode: number | null;
  statusText: string;
  cause: string | null;
  phases: { dns: number | null; connect: number | null; tls: number | null; wait: number | null; transfer: number | null };
  certExpiresAt: Date | null;
}

export interface Standing {
  /** Enough failed checks in a row to call it down. */
  down: boolean;
  /** Enough good ones in a row to call it over. */
  recovered: boolean;
  failingSince: Date | null;
}

/** Stores one check in all three places at once and says where the monitor stands. */
export async function recordCheck(check: CheckToStore): Promise<Standing | null> {
  const { websiteId, up, ms, phases } = check;
  const hour = utc(hourOf(check.at));
  const n = (value: number | null) => value ?? 0;
  // A name that is looked up is the least any measured check has.
  const phased = up && Object.values(phases).some((value) => value !== null);

  // A recheck: the check before it left something to make sure of, and a whole
  // interval has not passed since the last one that counts. Once it has, this is
  // when a check was due anyway, which happens when the interval is short.
  const [before] = await prismaClient.$queryRaw<{ recheck: boolean }[]>`
    SELECT CASE WHEN EXISTS (SELECT 1 FROM "Incident" WHERE "website_id" = w."id" AND "resolvedAt" IS NULL AND NOT "test")
             THEN w."passStreak" > 0 AND w."passStreak" < w."successesToClose"
             ELSE w."failStreak" > 0 AND w."failStreak" < w."failuresToAlert" END
           AND EXISTS (SELECT 1 FROM "WebsiteTick" t WHERE t."website_id" = w."id" AND NOT t."recheck" AND t."createdAt" <= ${utc(check.at)}::timestamp
                       AND t."createdAt" > ${utc(check.at)}::timestamp - make_interval(secs => w."intervalSeconds")) AS recheck
    FROM "Website" w WHERE w."id" = ${websiteId}
  `;
  // Removed while it was being checked.
  if (!before) return null;
  const { recheck } = before;

  const [, , rows] = await prismaClient.$transaction([
    prismaClient.websiteTick.create({
      data: {
        website_id: websiteId,
        region_id: check.regionId,
        createdAt: check.at,
        status: up ? "UP" : "DOWN",
        response_time_ms: ms,
        status_code: check.statusCode ?? 0,
        status_text: check.statusText,
        error_message: check.cause,
        dns_ms: phases.dns,
        connect_ms: phases.connect,
        tls_ms: phases.tls,
        wait_ms: phases.wait,
        transfer_ms: phases.transfer,
        recheck,
      },
      select: { id: true },
    }),
    prismaClient.$executeRaw`
      INSERT INTO "HourlyStat" AS h
        ("website_id", "hour", "up", "down", "sum_ms", "min_ms", "max_ms", "histogram",
         "phased", "sum_dns", "sum_connect", "sum_tls", "sum_wait", "sum_transfer")
      SELECT ${websiteId}, ${hour}::timestamp, ${up ? 1 : 0}::int, ${up ? 0 : 1}::int,
             ${up ? ms : 0}::int, ${up ? ms : null}::int, ${up ? ms : null}::int,
             ARRAY(SELECT CASE WHEN ${up} AND i = width_bucket(${ms}::int, ${BOUNDS}) THEN 1 ELSE 0 END FROM generate_series(0, ${BUCKETS - 1}::int) i ORDER BY i),
             ${phased ? 1 : 0}::int, ${phased ? n(phases.dns) : 0}::int, ${phased ? n(phases.connect) : 0}::int,
             ${phased ? n(phases.tls) : 0}::int, ${phased ? n(phases.wait) : 0}::int, ${phased ? n(phases.transfer) : 0}::int
      WHERE NOT ${recheck}::boolean
      ON CONFLICT ("website_id", "hour") DO UPDATE SET
        "up" = h."up" + EXCLUDED."up",
        "down" = h."down" + EXCLUDED."down",
        "sum_ms" = h."sum_ms" + EXCLUDED."sum_ms",
        "min_ms" = LEAST(h."min_ms", EXCLUDED."min_ms"),
        "max_ms" = GREATEST(h."max_ms", EXCLUDED."max_ms"),
        "histogram" = ARRAY(SELECT COALESCE(a, 0) + COALESCE(b, 0) FROM unnest(h."histogram", EXCLUDED."histogram") WITH ORDINALITY AS x(a, b, i) ORDER BY i),
        "phased" = h."phased" + EXCLUDED."phased",
        "sum_dns" = h."sum_dns" + EXCLUDED."sum_dns",
        "sum_connect" = h."sum_connect" + EXCLUDED."sum_connect",
        "sum_tls" = h."sum_tls" + EXCLUDED."sum_tls",
        "sum_wait" = h."sum_wait" + EXCLUDED."sum_wait",
        "sum_transfer" = h."sum_transfer" + EXCLUDED."sum_transfer"
    `,
    prismaClient.$queryRaw<{ fails: number; passes: number; to_alert: number; to_close: number; since: bigint | null; has_open: boolean }[]>`
      UPDATE "Website" w SET
        "failStreak" = CASE WHEN ${up} THEN 0 ELSE w."failStreak" + 1 END,
        "passStreak" = CASE WHEN ${up} THEN w."passStreak" + 1 ELSE 0 END,
        "failingSince" = CASE WHEN ${up} THEN NULL ELSE COALESCE(w."failingSince", ${utc(check.at)}::timestamp) END,
        "certExpiresAt" = COALESCE(${check.certExpiresAt ? utc(check.certExpiresAt) : null}::timestamp, w."certExpiresAt"),
        "nextCheckAt" = CASE
          WHEN (NOT ${up} AND NOT o.has AND w."failStreak" + 1 < w."failuresToAlert")
            OR (${up} AND o.has AND w."passStreak" + 1 < w."successesToClose")
          THEN LEAST(w."nextCheckAt", ${utc(new Date(Date.now() + RECHECK_MS))}::timestamp)
          ELSE w."nextCheckAt" END
      FROM (SELECT EXISTS (SELECT 1 FROM "Incident" WHERE "website_id" = ${websiteId} AND "resolvedAt" IS NULL AND NOT "test") AS has) o
      WHERE w."id" = ${websiteId}
      RETURNING w."failStreak" AS fails, w."passStreak" AS passes, w."failuresToAlert" AS to_alert, w."successesToClose" AS to_close,
                (extract(epoch from w."failingSince") * 1000)::bigint AS since, o.has AS has_open
    `,
  ]);
  const row = rows[0];
  if (!row) return null;
  return {
    down: !up && row.fails >= row.to_alert,
    recovered: up && row.has_open && row.passes >= row.to_close,
    failingSince: row.since === null ? null : new Date(Number(row.since)),
  };
}

/** A check that was taken: whose it is, and when, which tells it from a later one of the same monitor. */
export interface Claim {
  id: string;
  /** Its organization. Checks take turns by it. */
  org: string;
  queuedAt: Date;
}

/**
 * Takes the monitors whose time has come and sets their next time, in one
 * statement: two schedulers at once would not take the same one. One that was
 * missed for long, because nothing was running, is checked once and not once
 * for every time missed. One whose last check has not finished is left alone
 * and stays due. When there are more than `limit`, every organization gets its
 * first one before any gets its second.
 */
export function claimDue(limit: number, now = new Date()): Promise<Claim[]> {
  const isDue = Prisma.sql`w."nextCheckAt" <= ${utc(now)}::timestamp AND w."pausedAt" IS NULL
      AND (w."queuedAt" IS NULL OR w."queuedAt" < ${utc(new Date(now.getTime() - LOST_AFTER_MS))}::timestamp)`;
  // Asked again where the rows are locked: another scheduler may have just taken one.
  return prismaClient.$queryRaw`
    WITH due AS (
      SELECT w."id", COALESCE(t."org_id", w."id") AS org,
             row_number() OVER (PARTITION BY COALESCE(t."org_id", w."id") ORDER BY w."nextCheckAt") AS turn
      FROM "Website" w LEFT JOIN "Project" p ON p."id" = w."project_id" LEFT JOIN "Team" t ON t."id" = p."team_id"
      WHERE ${isDue} AND p."pausedAt" IS NULL
    ), taken AS (
      SELECT w."id", due.org FROM "Website" w JOIN due ON due."id" = w."id"
      WHERE ${isDue}
      ORDER BY due.turn, w."nextCheckAt" LIMIT ${limit}::int
      FOR UPDATE OF w SKIP LOCKED
    )
    UPDATE "Website" w SET
      "queuedAt" = ${utc(now)}::timestamp,
      "nextCheckAt" = GREATEST(w."nextCheckAt" + make_interval(secs => w."intervalSeconds"),
                               ${utc(now)}::timestamp + make_interval(secs => w."intervalSeconds" / 2.0))
    FROM taken WHERE w."id" = taken."id"
    RETURNING w."id", taken.org, w."queuedAt"
  `;
}

/**
 * Asked right before a check runs. The claim starts afresh, so the time it
 * waited does not count, and whoever still holds the old one can neither run
 * nor release it. False when it is that one: it was let go or queued again.
 */
export async function beginClaim(claim: Claim): Promise<boolean> {
  const { id, queuedAt } = claim;
  const now = new Date();
  const count = await prismaClient.$executeRaw`
    UPDATE "Website" SET "queuedAt" = ${utc(now)}::timestamp WHERE "id" = ${id} AND "queuedAt" = ${utc(queuedAt)}::timestamp`;
  if (count > 0) claim.queuedAt = now;
  return count > 0;
}

type Held = Pick<Claim, "id" | "queuedAt">;

/** This check is over, whatever came of it, so the next may be queued. Not where another already is. */
export async function releaseClaim({ id, queuedAt }: Held): Promise<void> {
  await prismaClient.$executeRaw`UPDATE "Website" SET "queuedAt" = NULL WHERE "id" = ${id} AND "queuedAt" = ${utc(queuedAt)}::timestamp`;
}

/** These checks never ran to their end, so they are due again at once: one of them may be making sure of an outage. */
export async function giveBackClaims(claims: Held[]): Promise<void> {
  if (claims.length === 0) return;
  await prismaClient.$executeRaw`
    UPDATE "Website" w SET "queuedAt" = NULL, "nextCheckAt" = LEAST(w."nextCheckAt", ${utc(new Date())}::timestamp)
    FROM unnest(${claims.map(({ id }) => id)}::text[], ${claims.map(({ queuedAt }) => utc(queuedAt))}::text[]) AS held(id, at)
    WHERE w."id" = held.id AND w."queuedAt" = held.at::timestamp
  `;
}

/** Adds up every hour from `from` until before `until` again, from the checks themselves. */
export function rebuildHours(from: Date, until: Date): Promise<number> {
  const counts = Prisma.raw(Array.from({ length: BUCKETS }, (_, i) => `COUNT(*) FILTER (WHERE ok AND b = ${i})`).join(", "));
  return prismaClient.$executeRaw`
    INSERT INTO "HourlyStat"
      ("website_id", "hour", "up", "down", "sum_ms", "min_ms", "max_ms", "histogram",
       "phased", "sum_dns", "sum_connect", "sum_tls", "sum_wait", "sum_transfer")
    SELECT "website_id", h,
           COUNT(*) FILTER (WHERE ok), COUNT(*) FILTER (WHERE NOT ok),
           COALESCE(SUM(ms) FILTER (WHERE ok), 0), MIN(ms) FILTER (WHERE ok), MAX(ms) FILTER (WHERE ok),
           ARRAY[${counts}]::int[],
           COUNT(*) FILTER (WHERE ok AND known),
           COALESCE(SUM("dns_ms") FILTER (WHERE ok), 0), COALESCE(SUM("connect_ms") FILTER (WHERE ok), 0),
           COALESCE(SUM("tls_ms") FILTER (WHERE ok), 0), COALESCE(SUM("wait_ms") FILTER (WHERE ok), 0),
           COALESCE(SUM("transfer_ms") FILTER (WHERE ok), 0)
    FROM (
      SELECT *, date_trunc('hour', "createdAt") AS h, "status" = 'UP' AS ok, "response_time_ms" AS ms,
             width_bucket("response_time_ms", ${BOUNDS}) AS b,
             COALESCE("dns_ms", "connect_ms", "tls_ms", "wait_ms", "transfer_ms") IS NOT NULL AS known
      FROM "WebsiteTick"
      WHERE "status" <> 'UNKNOWN' AND NOT "recheck" AND "createdAt" >= ${utc(hourOf(from))}::timestamp AND "createdAt" < ${utc(until)}::timestamp
    ) checks
    GROUP BY 1, 2
    ON CONFLICT ("website_id", "hour") DO UPDATE SET
      "up" = EXCLUDED."up", "down" = EXCLUDED."down", "sum_ms" = EXCLUDED."sum_ms", "min_ms" = EXCLUDED."min_ms",
      "max_ms" = EXCLUDED."max_ms", "histogram" = EXCLUDED."histogram", "phased" = EXCLUDED."phased", "sum_dns" = EXCLUDED."sum_dns",
      "sum_connect" = EXCLUDED."sum_connect", "sum_tls" = EXCLUDED."sum_tls", "sum_wait" = EXCLUDED."sum_wait",
      "sum_transfer" = EXCLUDED."sum_transfer"
  `;
}

/**
 * Lets go of checks older than RAW_DAYS, one hour of one monitor at a time and
 * only where the stored sums of that hour count exactly the same checks. An
 * hour with nothing but rechecks has no sums.
 */
export async function pruneChecks(now = new Date()): Promise<number> {
  const cutoff = utc(new Date(hourOf(now).getTime() - RAW_DAYS * DAY_MS));
  let removed = 0;
  for (let round = 0; round < 100; round++) {
    const count = await prismaClient.$executeRaw`
      DELETE FROM "WebsiteTick" t USING (
        SELECT raw."website_id", raw.h FROM (
          SELECT "website_id", date_trunc('hour', "createdAt") AS h,
                 COUNT(*) FILTER (WHERE "status" = 'UP' AND NOT "recheck") AS up, COUNT(*) FILTER (WHERE "status" = 'DOWN' AND NOT "recheck") AS down
          FROM "WebsiteTick" WHERE "createdAt" < ${cutoff}::timestamp GROUP BY 1, 2
        ) raw
        LEFT JOIN "HourlyStat" s ON s."website_id" = raw."website_id" AND s."hour" = raw.h
        WHERE COALESCE(s."up", 0) = raw.up AND COALESCE(s."down", 0) = raw.down
        LIMIT 500
      ) done
      WHERE t."website_id" = done."website_id" AND t."createdAt" >= done.h AND t."createdAt" < done.h + interval '1 hour'
    `;
    removed += count;
    if (count === 0) break;
  }
  await prismaClient.$executeRaw`DELETE FROM "HourlyStat" WHERE "hour" < ${utc(new Date(now.getTime() - HOURLY_DAYS * DAY_MS))}::timestamp`;
  return removed;
}

/** At the start: whatever was checked while other code was running is added up too. */
export const catchUpHours = (now = new Date()) =>
  rebuildHours(new Date(hourOf(now).getTime() - RAW_DAYS * DAY_MS + HOUR_MS), new Date(now.getTime() + HOUR_MS));

/**
 * Keeps how long monitors rested, when they run again: since they were paused
 * themselves, or since their project was. Nothing is kept of those that were
 * not. A check may still have finished after that, or the monitor may have come
 * to a paused project later, so it rested from its last check on; once the
 * checks themselves are gone, the sums still know the hour.
 */
export async function recordPauses(tx: Prisma.TransactionClient, ids: string[], since: "monitor" | "project", now = new Date()) {
  // Locked first, so one that is being removed is left out and does not fail the rest.
  await tx.$queryRaw`SELECT 1 FROM "Website" WHERE "id" = ANY(${ids}::text[]) ORDER BY "id" FOR NO KEY UPDATE`;
  const start = since === "monitor" ? Prisma.sql`w."pausedAt"` : Prisma.sql`p."pausedAt"`;
  await tx.$executeRaw`
    INSERT INTO "Pause" ("id", "website_id", "startedAt", "endedAt")
    SELECT gen_random_uuid()::text, rest."id", rest.start, ${utc(now)}::timestamp FROM (
      SELECT w."id", GREATEST(${start}, w."createdAt", COALESCE(
        (SELECT MAX(t."createdAt") FROM "WebsiteTick" t WHERE t."website_id" = w."id"),
        (SELECT MAX(h."hour") + INTERVAL '1 hour' FROM "HourlyStat" h WHERE h."website_id" = w."id")
      )) AS start
      FROM "Website" w LEFT JOIN "Project" p ON p."id" = w."project_id"
      WHERE w."id" = ANY(${ids}::text[]) AND ${start} IS NOT NULL
    ) rest WHERE rest.start < ${utc(now)}::timestamp
  `;
}

/** Once an hour: the hours that are over are added up afresh, then old checks and pauses go. */
export async function keepHouse(now = new Date()): Promise<number> {
  await prismaClient.pause.deleteMany({ where: { endedAt: { lt: new Date(now.getTime() - HOURLY_DAYS * DAY_MS) } } });
  await rebuildHours(new Date(hourOf(now).getTime() - 2 * DAY_MS), hourOf(now));
  return pruneChecks(now);
}
