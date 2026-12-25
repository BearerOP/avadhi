// Uptime figures, read straight from the checks table (WebsiteTick).
//
// The API uses these for the signed-in dashboard and the site uses them for
// public status pages, so both always show the same numbers.
//
// Times: "createdAt" is a timestamp without a time zone that holds UTC. Every
// query here compares it with an explicit `::timestamp` and reads it back as
// epoch milliseconds, so the database session's time zone never matters.

import { Prisma } from "./generated/prisma";
import { prismaClient } from "./index";

export const HISTORY_DAYS = 90;

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/** "pending" means no check has been recorded yet. */
export type ServiceState = "up" | "down" | "pending";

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
  createdAt: string;
  status: ServiceState;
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
}

export interface CheckRow {
  id: string;
  at: string;
  status: "UP" | "DOWN" | "UNKNOWN";
  statusCode: number;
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

export interface ServiceDetail {
  service: ServiceSummary;
  range: RangeKey;
  series: SeriesPoint[];
  stats: {
    avgMs: number | null;
    p95Ms: number | null;
    minMs: number | null;
    maxMs: number | null;
    checks: number;
    failed: number;
  };
  incidents: Incident[];
  checks: CheckRow[];
}

export type OverallState = "operational" | "partial" | "major" | "pending";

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

interface WebsiteRow {
  id: string;
  project_id?: string | null;
  name: string;
  url: string;
  createdAt: Date;
}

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

/**
 * Outages since `since`: each run of failed checks is one incident, from its
 * first failed check to the first check that passed again.
 */
export async function findIncidents(websiteIds: string[], since: Date): Promise<Incident[]> {
  if (websiteIds.length === 0) return [];

  const rows = await prismaClient.$queryRaw<
    {
      id: string;
      at: bigint;
      status_code: number;
      status_text: string;
      error_message: string | null;
      starts: boolean;
      ends: boolean;
      next_at: bigint | null;
    }[]
  >`
    SELECT id, at, status_code, status_text, error_message,
           (prev_status IS DISTINCT FROM 'DOWN') AS starts,
           (next_status IS DISTINCT FROM 'DOWN') AS ends,
           next_at
    FROM (
      SELECT "website_id" AS id,
             "status"::text AS status,
             "status_code", "status_text", "error_message",
             (extract(epoch from "createdAt") * 1000)::bigint AS at,
             LAG("status"::text) OVER w AS prev_status,
             LEAD("status"::text) OVER w AS next_status,
             (extract(epoch from LEAD("createdAt") OVER w) * 1000)::bigint AS next_at
      FROM "WebsiteTick"
      WHERE "website_id" IN (${Prisma.join(websiteIds)})
        AND "createdAt" >= ${since.toISOString()}::timestamp
        AND "status" <> 'UNKNOWN'
      WINDOW w AS (PARTITION BY "website_id" ORDER BY "createdAt")
    ) ticks
    WHERE status = 'DOWN'
      AND (prev_status IS DISTINCT FROM 'DOWN' OR next_status IS DISTINCT FROM 'DOWN')
    ORDER BY id, at
  `;

  const incidents: Incident[] = [];
  let open: Incident | null = null;

  for (const row of rows) {
    if (row.starts || !open || open.websiteId !== row.id) {
      open = {
        websiteId: row.id,
        startedAt: iso(row.at)!,
        resolvedAt: null,
        statusCode: row.status_code || null,
        reason: row.error_message || row.status_text || null,
      };
      incidents.push(open);
    }
    if (row.ends) {
      open.resolvedAt = iso(row.next_at);
      open = null;
    }
  }

  return incidents.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}

/** Current state, uptime windows and 90 days of history for each website. */
export async function summarizeServices(
  websites: WebsiteRow[],
  now = new Date()
): Promise<ServiceSummary[]> {
  return (await summarize(websites, now)).summaries;
}

async function summarize(
  websites: WebsiteRow[],
  now: Date
): Promise<{ summaries: ServiceSummary[]; incidents: Incident[] }> {
  if (websites.length === 0) return { summaries: [], incidents: [] };

  const ids = websites.map((website) => website.id);
  const idList = Prisma.join(ids);
  const dates = lastDays(HISTORY_DAYS, now);
  const historyStart = `${dates[0]}T00:00:00.000Z`;
  const dayAgo = new Date(now.getTime() - DAY_MS);

  const [daily, hourly, latest, incidents] = await Promise.all([
    prismaClient.$queryRaw<
      { id: string; day: string; up: number; down: number; avg_ms: number | null }[]
    >`
      SELECT "website_id" AS id,
             to_char("createdAt", 'YYYY-MM-DD') AS day,
             (COUNT(*) FILTER (WHERE "status" = 'UP'))::int AS up,
             (COUNT(*) FILTER (WHERE "status" = 'DOWN'))::int AS down,
             (ROUND(AVG("response_time_ms") FILTER (WHERE "status" = 'UP')))::int AS avg_ms
      FROM "WebsiteTick"
      WHERE "website_id" IN (${idList}) AND "createdAt" >= ${historyStart}::timestamp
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
      WHERE "website_id" IN (${idList}) AND "createdAt" >= ${dayAgo.toISOString()}::timestamp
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
    findIncidents(ids, new Date(now.getTime() - 30 * DAY_MS)),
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

  const incidentCount = new Map<string, number>();
  for (const incident of incidents) {
    incidentCount.set(incident.websiteId, (incidentCount.get(incident.websiteId) ?? 0) + 1);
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
    const status: ServiceState = !last ? "pending" : last.status === "DOWN" ? "down" : "up";

    return {
      id: website.id,
      projectId: website.project_id ?? null,
      name: website.name,
      url: website.url,
      createdAt: website.createdAt.toISOString(),
      status,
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
  website: WebsiteRow,
  range: RangeKey = "24h",
  now = new Date()
): Promise<ServiceDetail> {
  const { ms, bucketSeconds } = RANGES[range];
  const since = new Date(now.getTime() - ms).toISOString();

  const [summaries, seriesRows, statsRows, incidents, ticks] = await Promise.all([
    summarizeServices([website], now),
    prismaClient.$queryRaw<
      { t: bigint; avg_ms: number | null; min_ms: number | null; max_ms: number | null; up: number; down: number }[]
    >`
      SELECT (floor(extract(epoch from "createdAt") / ${bucketSeconds}::int) * ${bucketSeconds}::int)::bigint AS t,
             (ROUND(AVG("response_time_ms") FILTER (WHERE "status" = 'UP')))::int AS avg_ms,
             (MIN("response_time_ms") FILTER (WHERE "status" = 'UP'))::int AS min_ms,
             (MAX("response_time_ms") FILTER (WHERE "status" = 'UP'))::int AS max_ms,
             (COUNT(*) FILTER (WHERE "status" = 'UP'))::int AS up,
             (COUNT(*) FILTER (WHERE "status" = 'DOWN'))::int AS down
      FROM "WebsiteTick"
      WHERE "website_id" = ${website.id} AND "createdAt" >= ${since}::timestamp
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
      WHERE "website_id" = ${website.id} AND "createdAt" >= ${since}::timestamp
    `,
    findIncidents([website.id], new Date(now.getTime() - HISTORY_DAYS * DAY_MS)),
    prismaClient.websiteTick.findMany({
      where: { website_id: website.id },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { Region: { select: { name: true } } },
    }),
  ]);

  const stats = statsRows[0];

  return {
    service: summaries[0]!,
    range,
    series: seriesRows.map((row) => ({
      t: new Date(Number(row.t) * 1000).toISOString(),
      avgMs: row.avg_ms,
      minMs: row.min_ms,
      maxMs: row.max_ms,
      up: row.up,
      down: row.down,
    })),
    stats: {
      avgMs: stats?.avg_ms ?? null,
      p95Ms: stats?.p95_ms ?? null,
      minMs: stats?.min_ms ?? null,
      maxMs: stats?.max_ms ?? null,
      checks: (stats?.up ?? 0) + (stats?.down ?? 0),
      failed: stats?.down ?? 0,
    },
    // Outages that touch the chosen range: still open, or ended inside it.
    incidents: incidents
      .filter((incident) => incident.resolvedAt === null || incident.resolvedAt >= since)
      .slice(0, 50),
    checks: ticks.map((tick) => ({
      id: tick.id,
      at: tick.createdAt.toISOString(),
      status: tick.status,
      statusCode: tick.status_code,
      statusText: tick.status_text,
      ms: tick.response_time_ms,
      region: tick.Region.name,
      error: tick.error_message || null,
    })),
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
          Website: {
            select: { id: true, name: true, url: true, createdAt: true, project_id: true, project: { select: { name: true } } },
          },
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

  const reporting = services.filter((service) => service.status !== "pending");
  const down = reporting.filter((service) => service.status === "down").length;
  const overall: OverallState =
    reporting.length === 0
      ? "pending"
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
