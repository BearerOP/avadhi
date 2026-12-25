-- Teams own projects, monitors and status pages; the columns that said which
-- person did are no longer read or written by anything.

-- First, anything an API from before teams left without one goes to the first
-- team its creator leads.
UPDATE "public"."Project" p SET "team_id" = (
  SELECT m."team_id" FROM "public"."TeamMember" m WHERE m."user_id" = p."user_id" AND m."role" = 'LEAD' ORDER BY m."createdAt" LIMIT 1
) WHERE p."team_id" IS NULL AND p."user_id" IS NOT NULL;
UPDATE "public"."StatusPage" s SET "team_id" = (
  SELECT m."team_id" FROM "public"."TeamMember" m WHERE m."user_id" = s."user_id" AND m."role" = 'LEAD' ORDER BY m."createdAt" LIMIT 1
) WHERE s."team_id" IS NULL AND s."user_id" IS NOT NULL;

-- Their foreign keys and indexes go with them.
ALTER TABLE "public"."Project" DROP COLUMN "user_id";
ALTER TABLE "public"."Website" DROP COLUMN "user_id";
ALTER TABLE "public"."StatusPage" DROP COLUMN "user_id";
