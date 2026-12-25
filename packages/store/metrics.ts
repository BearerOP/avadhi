// Uptime figures. Up to a week they are read from the checks themselves
// (WebsiteTick), beyond that from the hourly sums (HourlyStat); checks.ts
// writes both. A check that only made sure of the one before it (recheck) is in
// none of the figures, only in the list of checks: checks.ts says why.
//
// The API uses these for the signed-in dashboard and the site uses them for
// public status pages, so both always show the same numbers.
//
// Times: "createdAt" is a timestamp without a time zone that holds UTC. Every
// query here compares it with an explicit `::timestamp` and reads it back as
// epoch milliseconds, so the database session's time zone never matters.

import { Prisma } from "./generated/prisma";
import { percentileOf } from "./checks";
import { prismaClient } from "./index";

export const HISTORY_DAYS = 90;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * "down" is an open incident, so one failed check that is still being made sure
 * of does not count. "pending" means no check has been recorded yet.
 */
export type ServiceState = "up" | "down" | "pending" | "paused";
export type MonitorType = "HTTP" | "KEYWORD" | "KEYWORD_ABSENT" | "STATUS" | "TCP" | "DNS";

export interface DayBucket {
  /** UTC day, YYYY-MM-DD. */
  date: string;
  up: number;
  down: number;
  /** Average response of the successful checks that day. */
  avgMs: number | null;
}

export interface ServiceSummary {
  id: string;
  /** The project this service belongs to. */
  projectId: string | null;
  name: string;
  url: string;
  type: MonitorType;
  intervalSeconds: number;
  createdAt: string;
  status: ServiceState;
  /** Since when, and whether it is the monitor or its whole project. */
  paused: { since: string; by: "monitor" | "project" } | null;
  /** The last check failed, and it is being checked again before anyone is told. */
  confirming: boolean;
  lastCheckedAt: string | null;
  lastStatusCode: number | null;
  lastResponseMs: number | null;
  lastError: string | null;
  /** Percent of checks that passed, two decimals. null when there were none. */
  uptime: { d1: number | null; d7: number | null; d30: number | null; d90: number | null };
  /** Average response of successful checks in the last 24 hours. */
  avgResponseMs: number | null;
  /** Outages that started in the last 30 days. */
  incidents30d: number;
  /** One entry per day, oldest first, always HISTORY_DAYS long. */
  days: DayBucket[];
  /** Average response per hour for the last 24 hours, oldest first. */
  spark: (number | null)[];
}

export interface Incident {
  id: string;
  websiteId: string;
  startedAt: string;
  /** null while the outage is still going on. */
  resolvedAt: string | null;
  statusCode: number | null;
  reason: string | null;
}

export interface SeriesPoint {
  /** Start of the bucket, ISO. */
  t: string;
  avgMs: number | null;
  minMs: number | null;
  maxMs: number | null;
  up: number;
  down: number;
  /** Average time per phase, or null when none of the checks was measured that way. */
  phases: PhaseTimes | null;
}

export interface PreviousPoint {
  /** The bucket of `series` it is compared with, ISO. */
  t: string;
  avgMs: number | null;
}

export interface PhaseTimes {
  dns: number;
  connect: number;
  tls: number;
  wait: number;
  transfer: number;
}

export interface CheckRow {
  id: string;
  at: string;
  status: "UP" | "DOWN" | "UNKNOWN";
  statusCode: number | null;
  statusText: string;
  ms: number;
  region: string;
  error: string | null;
}

export const RANGES = {
  "24h": { ms: DAY_MS, bucketSeconds: 300 },
  "7d": { ms: 7 * DAY_MS, bucketSeconds: 3600 },
  "30d": { ms: 30 * DAY_MS, bucketSeconds: 4 * 3600 },
  "90d": { ms: 90 * DAY_MS, bucketSeconds: 12 * 3600 },
} as const;

export type RangeKey = keyof typeof RANGES;

export const isRangeKey = (value: unknown): value is RangeKey =>
  typeof value === "string" && Object.prototype.hasOwnProperty.call(RANGES, value);

export interface PauseSpan {
  from: string;
  /** Null while it lasts. */
  to: string | null;
}

export interface ServiceDetail {
  service: ServiceSummary;
  range: RangeKey;
  series: SeriesPoint[];
  /** The same length of time just before, moved onto this one. Empty when it is no longer kept. */
  previous: PreviousPoint[];
  /** When it was paused, itself or with its project. Oldest first; they may overlap. */
  pauses: PauseSpan[];
  stats: {
    avgMs: number | null;
    p95Ms: number | null;
    minMs: number | null;
    maxMs: number | null;
    checks: number;
    failed: number;
    /** True when the 95th percentile is worked out from hourly sums. */
    approximate: boolean;
  };
  incidents: Incident[];
  checks: CheckRow[];
}

export type OverallState = "operational" | "partial" | "major" | "pending" | "paused";

export interface PublicService {
  name: string;
  /** The project's name, when several of its services are on the page. */
  group?: string | null;
  status: ServiceState;
  lastCheckedAt: string | null;
  uptime90: number | null;
  days: DayBucket[];
}

export interface PublicIncident {
  service: string;
  startedAt: string;
  resolvedAt: string | null;
}

export interface PublicStatusPage {
  slug: string;
  title: string;
  description: string | null;
  overall: OverallState;
  generatedAt: string;
  services: PublicService[];
  /** Outages of the last 30 days, newest first. */
  incidents: PublicIncident[];
}

/** What is read of a monitor to sum it up. */
export const monitorColumns = {
  id: true,
  project_id: true,
  name: true,
  url: true,
  type: true,
  intervalSeconds: true,
  createdAt: true,
  pausedAt: true,
  project: { select: { name: true, pausedAt: true } },
} satisfies Prisma.WebsiteSelect;

export type MonitorRow = Prisma.WebsiteGetPayload<{ select: typeof monitorColumns }>;

const iso = (ms: number | bigint | null | undefined) =>
  ms === null || ms === undefined ? null : new Date(Number(ms)).toISOString();

/** Percent with two decimals, or null when nothing was checked. */
export const percent = (up: number, down: number): number | null =>
  up + down === 0 ? null : Math.round((up / (up + down)) * 10_000) / 100;

/** The last `count` UTC days, oldest first, ending today. */
export function lastDays(count: number, now = new Date()): string[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({ length: count }, (_, i) =>
    new Date(today - (count - 1 - i) * DAY_MS).toISOString().slice(0, 10)
  );
}

/** Outages that were going on at any time since `since`, newest first. */
export async function findIncidents(websiteIds: string[], since: Date): Promise<Incident[]> {
  if (websiteIds.length === 0) return [];
  const rows = await prismaClient.incident.findMany({
    where: { test: false, website_id: { in: websiteIds }, OR: [{ resolvedAt: null }, { resolvedAt: { gte: since } }] },
    orderBy: { startedAt: "desc" },
    select: { id: true, website_id: true, startedAt: true, resolvedAt: true, status_code: true, cause: true },
    take: 2000,
  });
  return rows.map((row) => ({
    id: row.id,
    websiteId: row.website_id,
    startedAt: row.startedAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    statusCode: row.status_code,
    reason: row.cause || null,
  }));
}

/** Current state, uptime windows and 90 days of history for each website. */
export async function summarizeServices(
  websites: MonitorRow[],
  now = new Date()
): Promise<ServiceSummary[]> {
  return (await summarize(websites, now)).summaries;
}

async function summarize(
  websites: MonitorRow[],
  now: Date
): Promise<{ summaries: ServiceSummary[]; incidents: Incident[] }> {
  if (websites.length === 0) return { summaries: [], incidents: [] };

  const ids = websites.map((website) => website.id);
  const idList = Prisma.join(ids);
  const dates = lastDays(HISTORY_DAYS, now);
  const historyStart = `${dates[0]}T00:00:00.000Z`;
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const monthAgo = new Date(now.getTime() - 30 * DAY_MS).toISOString();

  const [daily, hourly, latest, incidents] = await Promise.all([
    prismaClient.$queryRaw<
      { id: string; day: string; up: number; down: number; avg_ms: number | null }[]
    >`
      SELECT "website_id" AS id,
             to_char("hour", 'YYYY-MM-DD') AS day,
             SUM("up")::int AS up,
             SUM("down")::int AS down,
             ROUND(SUM("sum_ms") / NULLIF(SUM("up"), 0))::int AS avg_ms
      FROM "HourlyStat"
      WHERE "website_id" IN (${idList}) AND "hour" >= ${historyStart}::timestamp
      GROUP BY 1, 2
    `,
    prismaClient.$queryRaw<
      { id: string; hour: number; up: number; down: number; sum_ms: bigint | null }[]
    >`
      SELECT "website_id" AS id,
             (floor(extract(epoch from "createdAt") / 3600))::int AS hour,
             (COUNT(*) FILTER (WHERE "status" = 'UP'))::int AS up,
             (COUNT(*) FILTER (WHERE "status" = 'DOWN'))::int AS down,
             (SUM("response_time_ms") FILTER (WHERE "status" = 'UP'))::bigint AS sum_ms
      FROM "WebsiteTick"
      WHERE "website_id" IN (${idList}) AND "createdAt" >= ${dayAgo.toISOString()}::timestamp AND NOT "recheck"
      GROUP BY 1, 2
    `,
    prismaClient.$queryRaw<
      {
        id: string;
        status: string;
        status_code: number;
        status_text: string;
        response_time_ms: number;
        error_message: string | null;
        at: bigint;
      }[]
    >`
      SELECT w.id, t.status, t.status_code, t.status_text, t.response_time_ms, t.error_message, t.at
      FROM unnest(ARRAY[${idList}]::text[]) AS w(id)
      CROSS JOIN LATERAL (
        SELECT "status"::text AS status, "status_code", "status_text", "response_time_ms",
               "error_message", (extract(epoch from "createdAt") * 1000)::bigint AS at
        FROM "WebsiteTick"
        WHERE "website_id" = w.id
        ORDER BY "createdAt" DESC
        LIMIT 1
      ) t
    `,
    findIncidents(ids, new Date(monthAgo)),
  ]);

  const dailyBySite = new Map<string, Map<string, (typeof daily)[number]>>();
  for (const row of daily) {
    if (!dailyBySite.has(row.id)) dailyBySite.set(row.id, new Map());
    dailyBySite.get(row.id)!.set(row.day, row);
  }

  const hourlyBySite = new Map<string, Map<number, (typeof hourly)[number]>>();
  for (const row of hourly) {
    if (!hourlyBySite.has(row.id)) hourlyBySite.set(row.id, new Map());
    hourlyBySite.get(row.id)!.set(row.hour, row);
  }

  const latestBySite = new Map(latest.map((row) => [row.id, row]));

  const isDown = new Set(incidents.filter((incident) => incident.resolvedAt === null).map((incident) => incident.websiteId));
  const incidentCount = new Map<string, number>();
  for (const incident of incidents) {
    if (incident.startedAt >= monthAgo) incidentCount.set(incident.websiteId, (incidentCount.get(incident.websiteId) ?? 0) + 1);
  }

  const currentHour = Math.floor(now.getTime() / HOUR_MS);

  const summaries = websites.map((website): ServiceSummary => {
    const siteDays = dailyBySite.get(website.id);
    const days: DayBucket[] = dates.map((date) => {
      const row = siteDays?.get(date);
      return { date, up: row?.up ?? 0, down: row?.down ?? 0, avgMs: row?.avg_ms ?? null };
    });

    const window = (count: number) => {
      const slice = days.slice(-count);
      return percent(
        slice.reduce((sum, day) => sum + day.up, 0),
        slice.reduce((sum, day) => sum + day.down, 0)
      );
    };

    const siteHours = hourlyBySite.get(website.id);
    const spark: (number | null)[] = [];
    let up24 = 0;
    let down24 = 0;
    let sum24 = 0;
    for (const row of siteHours?.values() ?? []) {
      up24 += row.up;
      down24 += row.down;
      sum24 += Number(row.sum_ms ?? 0);
    }
    for (let hour = currentHour - 23; hour <= currentHour; hour++) {
      const row = siteHours?.get(hour);
      spark.push(row && row.up > 0 ? Math.round(Number(row.sum_ms ?? 0) / row.up) : null);
    }

    const last = latestBySite.get(website.id);
    const pausedAt = website.pausedAt ?? website.project?.pausedAt ?? null;
    const status: ServiceState = pausedAt ? "paused" : isDown.has(website.id) ? "down" : last ? "up" : "pending";

    return {
      id: website.id,
      projectId: website.project_id ?? null,
      name: website.name,
      url: website.url,
      type: website.type,
      intervalSeconds: website.intervalSeconds,
      createdAt: website.createdAt.toISOString(),
      status,
      paused: pausedAt ? { since: pausedAt.toISOString(), by: website.pausedAt ? "monitor" : "project" } : null,
      confirming: status === "up" && last?.status === "DOWN",
      lastCheckedAt: iso(last?.at),
      lastStatusCode: last ? last.status_code || null : null,
      lastResponseMs: last ? last.response_time_ms : null,
      lastError: last?.status === "DOWN" ? last.error_message || last.status_text || null : null,
      uptime: { d1: percent(up24, down24), d7: window(7), d30: window(30), d90: window(HISTORY_DAYS) },
      avgResponseMs: up24 > 0 ? Math.round(sum24 / up24) : null,
      incidents30d: incidentCount.get(website.id) ?? 0,
      days,
      spark,
    };
  });

  return { summaries, incidents };
}

/** Everything the page of one service shows. */
export async function getServiceDetail(
  website: MonitorRow,
  range: RangeKey = "24h",
  now = new Date()
): Promise<ServiceDetail> {
  const { ms, bucketSeconds } = RANGES[range];
  const since = new Date(now.getTime() - ms).toISOString();

  const [summaries, figures, previous, incidents, rests, ticks] = await Promise.all([
    summarizeServices([website], now),
    ms <= 7 * DAY_MS ? fromChecks(website.id, since, bucketSeconds) : fromHours(website.id, since, bucketSeconds),
    before(website.id, now, ms, bucketSeconds),
    findIncidents([website.id], new Date(since)),
    prismaClient.pause.findMany({
      where: { website_id: website.id, endedAt: { gt: new Date(since) } },
      orderBy: { endedAt: "desc" },
      take: 500,
      select: { startedAt: true, endedAt: true },
    }),
    prismaClient.websiteTick.findMany({
      where: { website_id: website.id },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { Region: { select: { name: true } } },
    }),
  ]);

  return {
    service: summaries[0]!,
    range,
    ...figures,
    previous,
    pauses: [
      ...rests.map(({ startedAt, endedAt }) => ({ from: startedAt.toISOString(), to: endedAt.toISOString() })),
      // Checked after that, it came to a paused project later (see recordPauses).
      ...[website.pausedAt, website.project?.pausedAt].flatMap((at) => (at ? [{ from: [at.toISOString(), summaries[0]!.lastCheckedAt ?? ""].sort()[1]!, to: null }] : [])),
    ].sort((a, b) => a.from.localeCompare(b.from)),
    incidents: incidents.slice(0, 50),
    checks: ticks.map((tick) => ({
      id: tick.id,
      at: tick.createdAt.toISOString(),
      status: tick.status,
      statusCode: tick.status_code || null,
      statusText: tick.status_text,
      ms: tick.response_time_ms,
      region: tick.Region.name,
      error: tick.error_message || null,
    })),
  };
}

/**
 * Average response in the period before. Checks are kept for little more than a
 * week and hourly sums for 90 days, so a day is read from the checks, a week or
 * a month from the sums, and 90 days have nothing to be compared with. Every
 * range is a whole number of its buckets, so moved by its length they line up.
 * The sums are whole hours: a week starts with the hour it falls in, as its own
 * line does, and the hour the two periods meet in counts for both.
 */
async function before(id: string, now: Date, ms: number, bucketSeconds: number): Promise<PreviousPoint[]> {
  if (2 * ms > HISTORY_DAYS * DAY_MS) return [];
  const start = now.getTime() - 2 * ms;
  const from = new Date(bucketSeconds * 1000 === HOUR_MS ? Math.floor(start / HOUR_MS) * HOUR_MS : start).toISOString();
  const to = new Date(now.getTime() - ms).toISOString();
  const rows =
    ms <= DAY_MS
      ? await prismaClient.$queryRaw<{ t: bigint; avg_ms: number | null }[]>`
          SELECT (floor(extract(epoch from "createdAt") / ${bucketSeconds}::int) * ${bucketSeconds}::int)::bigint AS t,
                 (ROUND(AVG("response_time_ms") FILTER (WHERE "status" = 'UP')))::int AS avg_ms
          FROM "WebsiteTick"
          WHERE "website_id" = ${id} AND "createdAt" >= ${from}::timestamp AND "createdAt" < ${to}::timestamp AND NOT "recheck"
          GROUP BY 1
          ORDER BY 1
        `
      : await prismaClient.$queryRaw<{ t: bigint; avg_ms: number | null }[]>`
          SELECT (floor(extract(epoch from "hour") / ${bucketSeconds}::int) * ${bucketSeconds}::int)::bigint AS t,
                 ROUND(SUM("sum_ms") / NULLIF(SUM("up"), 0))::int AS avg_ms
          FROM "HourlyStat"
          WHERE "website_id" = ${id} AND "hour" >= ${from}::timestamp AND "hour" < ${to}::timestamp
          GROUP BY 1
          ORDER BY 1
        `;
  return rows.map((row) => ({ t: new Date(Number(row.t) * 1000 + ms).toISOString(), avgMs: row.avg_ms }));
}

type Figures = Pick<ServiceDetail, "series" | "stats">;

interface SeriesRow {
  t: bigint;
  avg_ms: number | null;
  min_ms: number | null;
  max_ms: number | null;
  up: number;
  down: number;
  phased: number;
  dns: number | null;
  connect: number | null;
  tls: number | null;
  wait: number | null;
  transfer: number | null;
}

const toPoint = (row: SeriesRow): SeriesPoint => ({
  t: new Date(Number(row.t) * 1000).toISOString(),
  avgMs: row.avg_ms,
  minMs: row.min_ms,
  maxMs: row.max_ms,
  up: row.up,
  down: row.down,
  phases: row.phased > 0 ? { dns: row.dns ?? 0, connect: row.connect ?? 0, tls: row.tls ?? 0, wait: row.wait ?? 0, transfer: row.transfer ?? 0 } : null,
});

/** Chart and totals from the checks themselves. */
async function fromChecks(id: string, since: string, bucketSeconds: number): Promise<Figures> {
  const known = Prisma.raw(`"status" = 'UP' AND COALESCE("dns_ms", "connect_ms", "tls_ms", "wait_ms", "transfer_ms") IS NOT NULL`);
  const [series, totals] = await Promise.all([
    prismaClient.$queryRaw<SeriesRow[]>`
      SELECT (floor(extract(epoch from "createdAt") / ${bucketSeconds}::int) * ${bucketSeconds}::int)::bigint AS t,
             (ROUND(AVG("response_time_ms") FILTER (WHERE "status" = 'UP')))::int AS avg_ms,
             (MIN("response_time_ms") FILTER (WHERE "status" = 'UP'))::int AS min_ms,
             (MAX("response_time_ms") FILTER (WHERE "status" = 'UP'))::int AS max_ms,
             (COUNT(*) FILTER (WHERE "status" = 'UP'))::int AS up,
             (COUNT(*) FILTER (WHERE "status" = 'DOWN'))::int AS down,
             (COUNT(*) FILTER (WHERE ${known}))::int AS phased,
             (AVG(COALESCE("dns_ms", 0)) FILTER (WHERE ${known}))::float8 AS dns,
             (AVG(COALESCE("connect_ms", 0)) FILTER (WHERE ${known}))::float8 AS connect,
             (AVG(COALESCE("tls_ms", 0)) FILTER (WHERE ${known}))::float8 AS tls,
             (AVG(COALESCE("wait_ms", 0)) FILTER (WHERE ${known}))::float8 AS wait,
             (AVG(COALESCE("transfer_ms", 0)) FILTER (WHERE ${known}))::float8 AS transfer
      FROM "WebsiteTick"
      WHERE "website_id" = ${id} AND "createdAt" >= ${since}::timestamp AND NOT "recheck"
      GROUP BY 1
      ORDER BY 1
    `,
    prismaClient.$queryRaw<
      { avg_ms: number | null; p95_ms: number | null; min_ms: number | null; max_ms: number | null; up: number; down: number }[]
    >`
      SELECT (ROUND(AVG("response_time_ms") FILTER (WHERE "status" = 'UP')))::int AS avg_ms,
             (ROUND((percentile_cont(0.95) WITHIN GROUP (ORDER BY "response_time_ms")
               FILTER (WHERE "status" = 'UP'))::numeric))::int AS p95_ms,
             (MIN("response_time_ms") FILTER (WHERE "status" = 'UP'))::int AS min_ms,
             (MAX("response_time_ms") FILTER (WHERE "status" = 'UP'))::int AS max_ms,
             (COUNT(*) FILTER (WHERE "status" = 'UP'))::int AS up,
             (COUNT(*) FILTER (WHERE "status" = 'DOWN'))::int AS down
      FROM "WebsiteTick"
      WHERE "website_id" = ${id} AND "createdAt" >= ${since}::timestamp AND NOT "recheck"
    `,
  ]);
  const total = totals[0]!;
  return {
    series: series.map(toPoint),
    stats: {
      avgMs: total.avg_ms,
      p95Ms: total.p95_ms,
      minMs: total.min_ms,
      maxMs: total.max_ms,
      checks: total.up + total.down,
      failed: total.down,
      approximate: false,
    },
  };
}

/** The same from the hourly sums, for ranges longer than checks are kept. */
async function fromHours(id: string, since: string, bucketSeconds: number): Promise<Figures> {
  const [series, hours] = await Promise.all([
    prismaClient.$queryRaw<SeriesRow[]>`
      SELECT (floor(extract(epoch from "hour") / ${bucketSeconds}::int) * ${bucketSeconds}::int)::bigint AS t,
             ROUND(SUM("sum_ms") / NULLIF(SUM("up"), 0))::int AS avg_ms,
             MIN("min_ms")::int AS min_ms, MAX("max_ms")::int AS max_ms,
             SUM("up")::int AS up, SUM("down")::int AS down, SUM("phased")::int AS phased,
             (SUM("sum_dns") / NULLIF(SUM("phased"), 0))::float8 AS dns,
             (SUM("sum_connect") / NULLIF(SUM("phased"), 0))::float8 AS connect,
             (SUM("sum_tls") / NULLIF(SUM("phased"), 0))::float8 AS tls,
             (SUM("sum_wait") / NULLIF(SUM("phased"), 0))::float8 AS wait,
             (SUM("sum_transfer") / NULLIF(SUM("phased"), 0))::float8 AS transfer
      FROM "HourlyStat"
      WHERE "website_id" = ${id} AND "hour" >= ${since}::timestamp
      GROUP BY 1
      ORDER BY 1
    `,
    prismaClient.hourlyStat.findMany({
      where: { website_id: id, hour: { gte: new Date(since) } },
      select: { up: true, down: true, sum_ms: true, min_ms: true, max_ms: true, histogram: true },
    }),
  ]);
  let up = 0;
  let down = 0;
  let sum = 0;
  let min: number | null = null;
  let max: number | null = null;
  const histogram: number[] = [];
  for (const hour of hours) {
    up += hour.up;
    down += hour.down;
    sum += Number(hour.sum_ms);
    if (hour.min_ms !== null) min = Math.min(min ?? Infinity, hour.min_ms);
    if (hour.max_ms !== null) max = Math.max(max ?? 0, hour.max_ms);
    for (const [index, count] of hour.histogram.entries()) histogram[index] = (histogram[index] ?? 0) + count;
  }
  return {
    series: series.map(toPoint),
    stats: {
      avgMs: up > 0 ? Math.round(sum / up) : null,
      p95Ms: percentileOf(histogram, 0.95, min, max),
      minMs: min,
      maxMs: max,
      checks: up + down,
      failed: down,
      approximate: true,
    },
  };
}

/**
 * What a public status page shows. Only the services its owner listed, by
 * their public names: no addresses, ids or account details leave here.
 */
export async function getPublicStatusPage(
  slug: string,
  now = new Date()
): Promise<PublicStatusPage | null> {
  const page = await prismaClient.statusPage.findUnique({
    where: { slug },
    // Only what is shown: this also runs on the web app, which can be deployed
    // a few minutes before the migration that adds a column.
    select: {
      slug: true,
      title: true,
      description: true,
      services: {
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
        select: {
          website_id: true,
          label: true,
          Website: { select: monitorColumns },
        },
      },
    },
  });

  if (!page) return null;

  const websites = page.services.map((entry) => entry.Website);
  const { summaries, incidents } = await summarize(websites, now);

  const publicName = new Map(
    page.services.map((entry) => [entry.website_id, entry.label?.trim() || entry.Website.name])
  );

  // A project is named on the page only when it has several services there,
  // and its services are kept together, in the place of its first one.
  const listed = new Map<string, number>();
  for (const { Website } of page.services) {
    if (Website.project_id) listed.set(Website.project_id, (listed.get(Website.project_id) ?? 0) + 1);
  }
  const groupOf = new Map(
    page.services.map(({ Website }) => [
      Website.id,
      Website.project_id && (listed.get(Website.project_id) ?? 0) > 1 ? (Website.project?.name ?? null) : null,
    ])
  );
  const firstSeen = new Map<string, number>();
  summaries.forEach((summary, index) => {
    const key = groupOf.get(summary.id) ? (summary.projectId as string) : summary.id;
    if (!firstSeen.has(key)) firstSeen.set(key, index);
  });
  const placed = summaries
    .map((summary, index) => ({
      summary,
      index,
      at: firstSeen.get(groupOf.get(summary.id) ? (summary.projectId as string) : summary.id) ?? index,
    }))
    .sort((a, b) => a.at - b.at || a.index - b.index)
    .map((entry) => entry.summary);

  const services: PublicService[] = placed.map((summary) => ({
    name: publicName.get(summary.id) ?? summary.name,
    group: groupOf.get(summary.id) ?? null,
    status: summary.status,
    lastCheckedAt: summary.lastCheckedAt,
    uptime90: summary.uptime.d90,
    days: summary.days,
  }));

  const reporting = services.filter((service) => service.status === "up" || service.status === "down");
  const down = reporting.filter((service) => service.status === "down").length;
  const overall: OverallState =
    reporting.length === 0
      ? services.length > 0 && services.every((service) => service.status === "paused")
        ? "paused"
        : "pending"
      : down === 0
        ? "operational"
        : down === reporting.length
          ? "major"
          : "partial";

  return {
    slug: page.slug,
    title: page.title,
    description: page.description,
    overall,
    generatedAt: now.toISOString(),
    services,
    incidents: incidents.slice(0, 20).map((incident) => ({
      service: publicName.get(incident.websiteId) ?? "Service",
      startedAt: incident.startedAt,
      resolvedAt: incident.resolvedAt,
    })),
  };
}
