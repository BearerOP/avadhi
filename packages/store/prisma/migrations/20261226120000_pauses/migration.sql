-- When monitors were paused, kept once they run again.
CREATE TABLE "public"."Pause" (
    "id" TEXT NOT NULL,
    "website_id" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Pause_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Pause_website_id_endedAt_idx" ON "public"."Pause"("website_id", "endedAt");

ALTER TABLE "public"."Pause" ADD CONSTRAINT "Pause_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "public"."Website"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Kept out of Supabase's Data API, like the other tables (see status_pages).
ALTER TABLE "public"."Pause" ENABLE ROW LEVEL SECURITY;
