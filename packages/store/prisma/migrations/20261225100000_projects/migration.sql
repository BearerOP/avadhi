-- CreateTable
CREATE TABLE "public"."Project" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "user_id" TEXT NOT NULL,

    CONSTRAINT "Project_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "public"."Website" ADD COLUMN "project_id" TEXT;

-- Every service that already exists becomes a project of one, with the
-- service's own name. The service's id is reused as the project's id: it is
-- already unique, and it needs no extension to generate.
INSERT INTO "public"."Project" ("id", "name", "createdAt", "updatedAt", "user_id")
SELECT "id", "name", "createdAt", CURRENT_TIMESTAMP, "user_id"
FROM "public"."Website"
WHERE "user_id" IS NOT NULL;

UPDATE "public"."Website" SET "project_id" = "id" WHERE "user_id" IS NOT NULL;

-- DropIndex
DROP INDEX "public"."Website_url_key";

-- CreateIndex
CREATE INDEX "Project_user_id_idx" ON "public"."Project"("user_id");

-- CreateIndex
CREATE INDEX "Website_project_id_idx" ON "public"."Website"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "Website_user_id_url_key" ON "public"."Website"("user_id", "url");

-- AddForeignKey
ALTER TABLE "public"."Project" ADD CONSTRAINT "Project_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Website" ADD CONSTRAINT "Website_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "public"."Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Kept out of Supabase's Data API, like the other tables (see status_pages).
ALTER TABLE "public"."Project" ENABLE ROW LEVEL SECURITY;
