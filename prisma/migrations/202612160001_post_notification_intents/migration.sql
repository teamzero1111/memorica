-- Timeline post notification intents reuse the existing update notification
-- outbox. Host posts without an EventUpdate leave updateId empty and point to
-- the mirrored SocialPost through postId. Existing rows stay untouched.
ALTER TABLE "WhatsAppUpdateNotification"
  ALTER COLUMN "updateId" DROP NOT NULL,
  ADD COLUMN "postId" TEXT,
  ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'host_update',
  ADD COLUMN "templateName" TEXT,
  ADD COLUMN "templateLanguage" TEXT,
  ADD COLUMN "targetPath" TEXT;

CREATE UNIQUE INDEX "WhatsAppUpdateNotification_postId_guestId_key"
  ON "WhatsAppUpdateNotification"("postId", "guestId");

CREATE INDEX "WhatsAppUpdateNotification_postId_status_idx"
  ON "WhatsAppUpdateNotification"("postId", "status");

ALTER TABLE "WhatsAppUpdateNotification"
  ADD CONSTRAINT "WhatsAppUpdateNotification_postId_fkey"
  FOREIGN KEY ("postId") REFERENCES "SocialPost"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;
