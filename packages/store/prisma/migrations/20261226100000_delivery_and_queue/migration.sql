-- Columns only: the code that uses them ships in the next push.

-- Alerts: waits count from opening, levels are copied, messages are kept until sent.
ALTER TABLE "Incident" ADD COLUMN "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN "policy" JSONB;
UPDATE "Incident" SET "openedAt" = "startedAt";

ALTER TABLE "IncidentRecipient" ADD COLUMN "sendAt" TIMESTAMP(3),
ADD COLUMN "pending" JSONB,
ADD COLUMN "tries" INTEGER NOT NULL DEFAULT 0;
CREATE INDEX "IncidentRecipient_sendAt_idx" ON "IncidentRecipient"("sendAt");

-- Checks: queued once at a time, and rechecks told apart from scheduled ones.
ALTER TABLE "Website" ADD COLUMN "queuedAt" TIMESTAMP(3);
ALTER TABLE "WebsiteTick" ADD COLUMN "recheck" BOOLEAN NOT NULL DEFAULT false;
