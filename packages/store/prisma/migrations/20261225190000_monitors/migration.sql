-- Times are written as UTC, whatever the database's own time zone is.
SET timezone TO 'UTC';

-- CreateEnum
CREATE TYPE "public"."MonitorType" AS ENUM ('HTTP', 'KEYWORD', 'KEYWORD_ABSENT', 'STATUS', 'TCP', 'DNS');

-- AlterTable
ALTER TABLE "public"."Project" ADD COLUMN     "pausedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "public"."Website" ADD COLUMN     "authSecret" TEXT,
ADD COLUMN     "authUser" TEXT,
ADD COLUMN     "body" TEXT,
ADD COLUMN     "certExpiresAt" TIMESTAMP(3),
ADD COLUMN     "dnsExpected" TEXT,
ADD COLUMN     "dnsType" TEXT,
ADD COLUMN     "failStreak" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "failingSince" TIMESTAMP(3),
ADD COLUMN     "failuresToAlert" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN     "followRedirects" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "headerNames" TEXT[],
ADD COLUMN     "headers" TEXT,
ADD COLUMN     "intervalSeconds" INTEGER NOT NULL DEFAULT 300,
ADD COLUMN     "keyword" TEXT,
ADD COLUMN     "method" TEXT NOT NULL DEFAULT 'GET',
ADD COLUMN     "nextCheckAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "passStreak" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pausedAt" TIMESTAMP(3),
ADD COLUMN     "statuses" INTEGER[],
ADD COLUMN     "successesToClose" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN     "timeoutSeconds" INTEGER NOT NULL DEFAULT 20,
ADD COLUMN     "type" "public"."MonitorType" NOT NULL DEFAULT 'HTTP';

-- AlterTable
ALTER TABLE "public"."WebsiteTick" ADD COLUMN     "connect_ms" INTEGER,
ADD COLUMN     "dns_ms" INTEGER,
ADD COLUMN     "tls_ms" INTEGER,
ADD COLUMN     "transfer_ms" INTEGER,
ADD COLUMN     "wait_ms" INTEGER;

-- CreateTable
CREATE TABLE "public"."HourlyStat" (
    "website_id" TEXT NOT NULL,
    "hour" TIMESTAMP(3) NOT NULL,
    "up" INTEGER NOT NULL DEFAULT 0,
    "down" INTEGER NOT NULL DEFAULT 0,
    "sum_ms" BIGINT NOT NULL DEFAULT 0,
    "min_ms" INTEGER,
    "max_ms" INTEGER,
    "histogram" INTEGER[],
    "phased" INTEGER NOT NULL DEFAULT 0,
    "sum_dns" BIGINT NOT NULL DEFAULT 0,
    "sum_connect" BIGINT NOT NULL DEFAULT 0,
    "sum_tls" BIGINT NOT NULL DEFAULT 0,
    "sum_wait" BIGINT NOT NULL DEFAULT 0,
    "sum_transfer" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "HourlyStat_pkey" PRIMARY KEY ("website_id","hour")
);

-- CreateIndex
CREATE INDEX "HourlyStat_hour_idx" ON "public"."HourlyStat"("hour");

-- CreateIndex
CREATE INDEX "Website_nextCheckAt_idx" ON "public"."Website"("nextCheckAt");

-- AddForeignKey
ALTER TABLE "public"."HourlyStat" ADD CONSTRAINT "HourlyStat_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "public"."Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Supabase answers for tables without row security over its public API.
ALTER TABLE "public"."HourlyStat" ENABLE ROW LEVEL SECURITY;

-- Spread what exists over the next five minutes, not all in one moment.
UPDATE "public"."Website" SET "nextCheckAt" = (now() + random() * interval '5 minutes')::timestamp;

-- Every hour checked so far, added up. The bounds are HISTOGRAM_BOUNDS in
-- stats.ts, which also redoes the latest hours when the new code starts.
INSERT INTO "public"."HourlyStat" ("website_id", "hour", "up", "down", "sum_ms", "min_ms", "max_ms", "histogram")
SELECT "website_id", h,
       COUNT(*) FILTER (WHERE ok), COUNT(*) FILTER (WHERE NOT ok),
       COALESCE(SUM(ms) FILTER (WHERE ok), 0), MIN(ms) FILTER (WHERE ok), MAX(ms) FILTER (WHERE ok),
       ARRAY[
         COUNT(*) FILTER (WHERE ok AND b = 0), COUNT(*) FILTER (WHERE ok AND b = 1), COUNT(*) FILTER (WHERE ok AND b = 2),
         COUNT(*) FILTER (WHERE ok AND b = 3), COUNT(*) FILTER (WHERE ok AND b = 4), COUNT(*) FILTER (WHERE ok AND b = 5),
         COUNT(*) FILTER (WHERE ok AND b = 6), COUNT(*) FILTER (WHERE ok AND b = 7), COUNT(*) FILTER (WHERE ok AND b = 8),
         COUNT(*) FILTER (WHERE ok AND b = 9), COUNT(*) FILTER (WHERE ok AND b = 10), COUNT(*) FILTER (WHERE ok AND b = 11),
         COUNT(*) FILTER (WHERE ok AND b = 12), COUNT(*) FILTER (WHERE ok AND b = 13), COUNT(*) FILTER (WHERE ok AND b = 14)
       ]::int[]
FROM (
  SELECT "website_id", date_trunc('hour', "createdAt") AS h, "status" = 'UP' AS ok, "response_time_ms" AS ms,
         width_bucket("response_time_ms", ARRAY[50, 100, 150, 200, 300, 400, 500, 750, 1000, 1500, 2000, 3000, 5000, 10000]) AS b
  FROM "public"."WebsiteTick"
  WHERE "status" <> 'UNKNOWN'
) checks
GROUP BY 1, 2;

-- Past outages were worked out from the checks each time they were shown, and
-- the checks will no longer be kept that long. Store the ones that are over.
-- Nobody is told about these: "notified" is empty and they are resolved.
INSERT INTO "public"."Incident" ("id", "website_id", "startedAt", "resolvedAt", "cause", "status_code", "ackToken", "notified")
SELECT gen_random_uuid()::text, runs."website_id", runs.started, runs.ended, LEFT(COALESCE(runs.cause, ''), 300), NULLIF(runs.code, 0),
       replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), ARRAY[]::text[]
FROM (
  SELECT "website_id", MIN("createdAt") AS started, MAX(next_at) AS ended,
         (ARRAY_AGG(COALESCE(NULLIF("error_message", ''), "status_text") ORDER BY "createdAt"))[1] AS cause,
         (ARRAY_AGG("status_code" ORDER BY "createdAt"))[1] AS code,
         BOOL_OR(next_at IS NULL) AS going_on
  FROM (
    SELECT *, LEAD("createdAt") OVER (PARTITION BY "website_id" ORDER BY "createdAt") AS next_at,
           COUNT(*) FILTER (WHERE "status" = 'UP') OVER (PARTITION BY "website_id" ORDER BY "createdAt") AS run
    FROM "public"."WebsiteTick"
    WHERE "status" <> 'UNKNOWN'
  ) ticks
  WHERE "status" = 'DOWN'
  GROUP BY "website_id", run
) runs
WHERE NOT runs.going_on
  AND NOT EXISTS (
    SELECT 1 FROM "public"."Incident" i
    WHERE i."website_id" = runs."website_id" AND i."startedAt" <= runs.ended AND COALESCE(i."resolvedAt", 'infinity') >= runs.started
  );
