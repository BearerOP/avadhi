// How checks are stored: each one as it is (WebsiteTick) for 8 days, and added
// up by the hour (HourlyStat) for 90. Everything longer than a week is read
// from the hours, so a year of monitoring does not need a year of rows.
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

/**
 * Takes the monitors whose time has come and sets their next time, in one
 * statement: two schedulers at once would not take the same one. One that was
 * missed for long, because nothing was running, is checked once and not once
 * for every time missed.
 */
export function claimDue(limit: number, now = new Date()): Promise<{ id: string; url: string }[]> {
  return prismaClient.$queryRaw`
    UPDATE "Website" SET "nextCheckAt" = GREATEST("nextCheckAt" + make_interval(secs => "intervalSeconds"),
                                                  ${utc(now)}::timestamp + make_interval(secs => "intervalSeconds" / 2.0))
    WHERE "id" IN (
      SELECT w."id" FROM "Website" w LEFT JOIN "Project" p ON p."id" = w."project_id"
      WHERE w."nextCheckAt" <= ${utc(now)}::timestamp AND w."pausedAt" IS NULL AND p."pausedAt" IS NULL
      ORDER BY w."nextCheckAt" LIMIT ${limit}::int
      FOR UPDATE OF w SKIP LOCKED
    )
    RETURNING "id", "url"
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
      WHERE "status" <> 'UNKNOWN' AND "createdAt" >= ${utc(hourOf(from))}::timestamp AND "createdAt" < ${utc(until)}::timestamp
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
 * only where the stored sums of that hour count exactly the same checks.
 */
export async function pruneChecks(now = new Date()): Promise<number> {
  const cutoff = utc(new Date(hourOf(now).getTime() - RAW_DAYS * DAY_MS));
  let removed = 0;
  for (let round = 0; round < 100; round++) {
    const count = await prismaClient.$executeRaw`
      DELETE FROM "WebsiteTick" t USING (
        SELECT raw."website_id", raw.h FROM (
          SELECT "website_id", date_trunc('hour', "createdAt") AS h,
                 COUNT(*) FILTER (WHERE "status" = 'UP') AS up, COUNT(*) FILTER (WHERE "status" = 'DOWN') AS down
          FROM "WebsiteTick" WHERE "createdAt" < ${cutoff}::timestamp GROUP BY 1, 2
        ) raw
        JOIN "HourlyStat" s ON s."website_id" = raw."website_id" AND s."hour" = raw.h AND s."up" = raw.up AND s."down" = raw.down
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

/** Once an hour: the hours that are over are added up afresh, then old checks go. */
export async function keepHouse(now = new Date()): Promise<number> {
  await rebuildHours(new Date(hourOf(now).getTime() - 2 * DAY_MS), hourOf(now));
  return pruneChecks(now);
}
