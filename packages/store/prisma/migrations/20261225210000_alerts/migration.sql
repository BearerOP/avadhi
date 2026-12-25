-- Times written by this migration are UTC, whatever the server's setting.
SET timezone TO 'UTC';

-- CreateEnum
CREATE TYPE "public"."ChannelKind" AS ENUM ('SLACK', 'DISCORD', 'WEBHOOK');

-- AlterTable
ALTER TABLE "public"."EscalationStep" ADD COLUMN     "channels" TEXT[],
ADD COLUMN     "roles" "public"."TeamRole"[],
ADD COLUMN     "team_id" TEXT,
ADD COLUMN     "users" TEXT[],
ALTER COLUMN "project_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "public"."Incident" ADD COLUMN     "acknowledgedBy" TEXT,
ADD COLUMN     "teamToldAt" TIMESTAMP(3),
ADD COLUMN     "test" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "public"."Project" ADD COLUMN     "repeatAfter" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "repeats" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "public"."Team" ADD COLUMN     "repeatAfter" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "repeats" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "public"."Website" ADD COLUMN     "certWarned" INTEGER;

-- CreateTable
CREATE TABLE "public"."Channel" (
    "id" TEXT NOT NULL,
    "team_id" TEXT NOT NULL,
    "kind" "public"."ChannelKind" NOT NULL,
    "name" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "secret" TEXT,
    "problem" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Channel_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."IncidentRecipient" (
    "id" TEXT NOT NULL,
    "incident_id" TEXT NOT NULL,
    "email" TEXT,
    "channel_id" TEXT,
    "name" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 0,
    "toldAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "unavailableAt" TIMESTAMP(3),

    CONSTRAINT "IncidentRecipient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."IncidentEvent" (
    "id" TEXT NOT NULL,
    "incident_id" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "kind" TEXT NOT NULL,
    "actor" TEXT,
    "text" TEXT NOT NULL DEFAULT '',
    "level" INTEGER,

    CONSTRAINT "IncidentEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Channel_team_id_idx" ON "public"."Channel"("team_id");

-- CreateIndex
CREATE UNIQUE INDEX "IncidentRecipient_token_key" ON "public"."IncidentRecipient"("token");

-- CreateIndex
CREATE UNIQUE INDEX "IncidentRecipient_incident_id_email_key" ON "public"."IncidentRecipient"("incident_id", "email");

-- CreateIndex
CREATE UNIQUE INDEX "IncidentRecipient_incident_id_channel_id_key" ON "public"."IncidentRecipient"("incident_id", "channel_id");

-- CreateIndex
CREATE INDEX "IncidentEvent_incident_id_at_idx" ON "public"."IncidentEvent"("incident_id", "at");

-- CreateIndex
CREATE UNIQUE INDEX "EscalationStep_team_id_position_key" ON "public"."EscalationStep"("team_id", "position");

-- AddForeignKey
ALTER TABLE "public"."EscalationStep" ADD CONSTRAINT "EscalationStep_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "public"."Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Channel" ADD CONSTRAINT "Channel_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "public"."Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."IncidentRecipient" ADD CONSTRAINT "IncidentRecipient_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "public"."Incident"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."IncidentEvent" ADD CONSTRAINT "IncidentEvent_incident_id_fkey" FOREIGN KEY ("incident_id") REFERENCES "public"."Incident"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Levels belong to a team or to a project, never to both or neither.
ALTER TABLE "public"."EscalationStep" ADD CONSTRAINT "EscalationStep_one_owner" CHECK (("project_id" IS NULL) <> ("team_id" IS NULL));

-- A test may run beside a real incident, but only one of each at a time.
-- (Prisma cannot describe a partial index, so these exist only here.)
DROP INDEX "public"."Incident_one_open_per_website";
CREATE UNIQUE INDEX "Incident_one_open_per_website" ON "public"."Incident"("website_id", "test") WHERE "resolvedAt" IS NULL;

-- Kept out of Supabase's Data API, like the other tables (see status_pages).
ALTER TABLE "public"."Channel" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."IncidentRecipient" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."IncidentEvent" ENABLE ROW LEVEL SECURITY;
