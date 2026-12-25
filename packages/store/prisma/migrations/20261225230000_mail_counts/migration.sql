-- Emails sent per organization and day, for the daily limits.
CREATE TABLE "public"."MailCount" (
    "org_id" TEXT NOT NULL,
    "day" DATE NOT NULL,
    "sent" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "MailCount_pkey" PRIMARY KEY ("org_id","day")
);

CREATE INDEX "MailCount_day_idx" ON "public"."MailCount"("day");

ALTER TABLE "public"."MailCount" ADD CONSTRAINT "MailCount_org_id_fkey" FOREIGN KEY ("org_id") REFERENCES "public"."Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Kept out of Supabase's Data API, like the other tables (see status_pages).
ALTER TABLE "public"."MailCount" ENABLE ROW LEVEL SECURITY;
