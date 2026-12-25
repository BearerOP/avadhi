-- CreateTable
CREATE TABLE "public"."EscalationStep" (
    "id" TEXT NOT NULL,
    "project_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "afterMinutes" INTEGER NOT NULL DEFAULT 0,
    "emails" TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EscalationStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."Incident" (
    "id" TEXT NOT NULL,
    "website_id" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledgedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "cause" TEXT NOT NULL DEFAULT '',
    "status_code" INTEGER,
    "level" INTEGER NOT NULL DEFAULT 0,
    "ackToken" TEXT NOT NULL,
    "notified" TEXT[],

    CONSTRAINT "Incident_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "EscalationStep_project_id_position_key" ON "public"."EscalationStep"("project_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "Incident_ackToken_key" ON "public"."Incident"("ackToken");

-- CreateIndex
CREATE INDEX "Incident_website_id_resolvedAt_idx" ON "public"."Incident"("website_id", "resolvedAt");

-- CreateIndex
CREATE INDEX "Incident_resolvedAt_acknowledgedAt_idx" ON "public"."Incident"("resolvedAt", "acknowledgedAt");

-- One open incident per service at most, however many checks fail at once.
-- (Prisma cannot describe a partial index, so it exists only here.)
CREATE UNIQUE INDEX "Incident_one_open_per_website" ON "public"."Incident"("website_id") WHERE "resolvedAt" IS NULL;

-- AddForeignKey
ALTER TABLE "public"."EscalationStep" ADD CONSTRAINT "EscalationStep_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Incident" ADD CONSTRAINT "Incident_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "public"."Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Kept out of Supabase's Data API, like the other tables (see status_pages).
ALTER TABLE "public"."EscalationStep" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Incident" ENABLE ROW LEVEL SECURITY;
