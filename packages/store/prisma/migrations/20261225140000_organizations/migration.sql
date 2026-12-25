-- Prisma reads these columns as UTC, whatever the database's own time zone is.
SET timezone TO 'UTC';

-- CreateEnum
CREATE TYPE "public"."OrgRole" AS ENUM ('OWNER', 'ADMIN', 'MEMBER');

-- CreateEnum
CREATE TYPE "public"."TeamRole" AS ENUM ('LEAD', 'RESPONDER', 'VIEWER');

-- DropForeignKey
ALTER TABLE "public"."Project" DROP CONSTRAINT "Project_user_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."StatusPage" DROP CONSTRAINT "StatusPage_user_id_fkey";

-- DropForeignKey
ALTER TABLE "public"."Website" DROP CONSTRAINT "Website_user_id_fkey";

-- DropIndex
DROP INDEX "public"."Website_user_id_url_key";

-- AlterTable
ALTER TABLE "public"."Project" ADD COLUMN     "team_id" TEXT,
ALTER COLUMN "user_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "public"."StatusPage" ADD COLUMN     "team_id" TEXT,
ALTER COLUMN "user_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "public"."Organization" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Organization_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."OrgMember" (
    "org_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" "public"."OrgRole" NOT NULL DEFAULT 'MEMBER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OrgMember_pkey" PRIMARY KEY ("org_id","user_id")
);

-- CreateTable
CREATE TABLE "public"."Team" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Team_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."TeamMember" (
    "team_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "role" "public"."TeamRole" NOT NULL DEFAULT 'RESPONDER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TeamMember_pkey" PRIMARY KEY ("team_id","user_id")
);

-- CreateTable
CREATE TABLE "public"."Invitation" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "orgRole" "public"."OrgRole" NOT NULL DEFAULT 'MEMBER',
    "team_id" TEXT,
    "teamRole" "public"."TeamRole" NOT NULL DEFAULT 'RESPONDER',
    "tokenHash" TEXT NOT NULL,
    "invited_by" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Invitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."AuditEntry" (
    "id" TEXT NOT NULL,
    "org_id" TEXT NOT NULL,
    "actor_id" TEXT,
    "actor" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditEntry_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Organization_slug_key" ON "public"."Organization"("slug");

-- CreateIndex
CREATE INDEX "OrgMember_user_id_idx" ON "public"."OrgMember"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "Team_org_id_name_key" ON "public"."Team"("org_id", "name");

-- CreateIndex
CREATE INDEX "TeamMember_user_id_idx" ON "public"."TeamMember"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_tokenHash_key" ON "public"."Invitation"("tokenHash");

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_org_id_email_key" ON "public"."Invitation"("org_id", "email");

-- CreateIndex
CREATE INDEX "AuditEntry_org_id_createdAt_idx" ON "public"."AuditEntry"("org_id", "createdAt");

-- CreateIndex
CREATE INDEX "Project_team_id_idx" ON "public"."Project"("team_id");

-- CreateIndex
CREATE INDEX "StatusPage_team_id_idx" ON "public"."StatusPage"("team_id");

-- CreateIndex
CREATE INDEX "Website_user_id_idx" ON "public"."Website"("user_id");

-- AddForeignKey
ALTER TABLE "public"."OrgMember" ADD CONSTRAINT "OrgMember_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."OrgMember" ADD CONSTRAINT "OrgMember_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Team" ADD CONSTRAINT "Team_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."TeamMember" ADD CONSTRAINT "TeamMember_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "public"."Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."TeamMember" ADD CONSTRAINT "TeamMember_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Invitation" ADD CONSTRAINT "Invitation_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Invitation" ADD CONSTRAINT "Invitation_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "public"."Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Invitation" ADD CONSTRAINT "Invitation_invited_by_fkey" FOREIGN KEY ("invited_by") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."AuditEntry" ADD CONSTRAINT "AuditEntry_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Project" ADD CONSTRAINT "Project_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "public"."Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Project" ADD CONSTRAINT "Project_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Website" ADD CONSTRAINT "Website_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."StatusPage" ADD CONSTRAINT "StatusPage_team_id_fkey" FOREIGN KEY ("team_id") REFERENCES "public"."Team"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."StatusPage" ADD CONSTRAINT "StatusPage_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."User"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Kept out of Supabase's Data API, like the other tables (see status_pages).
ALTER TABLE "public"."Organization" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."OrgMember" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Team" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."TeamMember" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."Invitation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."AuditEntry" ENABLE ROW LEVEL SECURITY;

-- Every account gets an organization of its own with one team, "General",
-- which takes over the projects and status pages the account had. The same
-- names and addresses are made for new accounts in apps/api/utils/access.ts.
DO $$
DECLARE
  person RECORD;
  new_org TEXT;
  new_team TEXT;
  first_name TEXT;
  base TEXT;
BEGIN
  FOR person IN SELECT "id", "name", "email" FROM "public"."User" ORDER BY "createdAt" LOOP
    new_org := gen_random_uuid()::text;
    new_team := gen_random_uuid()::text;
    first_name := left(split_part(btrim(coalesce(nullif(btrim(person."name"), ''), split_part(person."email", '@', 1))), ' ', 1), 40);
    base := btrim(left(regexp_replace(lower(first_name), '[^a-z0-9]+', '-', 'g'), 30), '-');
    IF base = '' THEN base := 'org'; END IF;

    INSERT INTO "public"."Organization" ("id", "name", "slug", "updatedAt")
    VALUES (new_org, first_name || '''s organization', base || '-' || left(md5(person."id"), 6), CURRENT_TIMESTAMP);
    INSERT INTO "public"."OrgMember" ("org_id", "user_id", "role") VALUES (new_org, person."id", 'OWNER');
    INSERT INTO "public"."Team" ("id", "org_id", "name", "updatedAt") VALUES (new_team, new_org, 'General', CURRENT_TIMESTAMP);
    INSERT INTO "public"."TeamMember" ("team_id", "user_id", "role") VALUES (new_team, person."id", 'LEAD');
    UPDATE "public"."Project" SET "team_id" = new_team WHERE "user_id" = person."id";
    UPDATE "public"."StatusPage" SET "team_id" = new_team WHERE "user_id" = person."id";
  END LOOP;
END $$;
