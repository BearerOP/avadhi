-- CreateTable
CREATE TABLE "public"."StatusPage" (
    "id" TEXT NOT NULL,
    "slug" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "user_id" TEXT NOT NULL,

    CONSTRAINT "StatusPage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "public"."StatusPageService" (
    "status_page_id" TEXT NOT NULL,
    "website_id" TEXT NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "label" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StatusPageService_pkey" PRIMARY KEY ("status_page_id","website_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "StatusPage_slug_key" ON "public"."StatusPage"("slug");

-- CreateIndex
CREATE INDEX "StatusPage_user_id_idx" ON "public"."StatusPage"("user_id");

-- CreateIndex
CREATE INDEX "StatusPageService_website_id_idx" ON "public"."StatusPageService"("website_id");

-- AddForeignKey
ALTER TABLE "public"."StatusPage" ADD CONSTRAINT "StatusPage_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."StatusPageService" ADD CONSTRAINT "StatusPageService_status_page_id_fkey" FOREIGN KEY ("status_page_id") REFERENCES "public"."StatusPage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."StatusPageService" ADD CONSTRAINT "StatusPageService_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "public"."Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Supabase serves every table in "public" through its Data API unless
-- row-level security is on. The app connects as the tables' owner, which
-- row-level security does not restrict, so this changes nothing for the app
-- and keeps the tables out of that API. On plain Postgres it is harmless.
ALTER TABLE "public"."StatusPage" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."StatusPageService" ENABLE ROW LEVEL SECURITY;
