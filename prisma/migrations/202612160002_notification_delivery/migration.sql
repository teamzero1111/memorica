ALTER TABLE "WhatsAppUpdateNotification" ADD COLUMN "senderPhoneNumberId" TEXT;
CREATE INDEX "WhatsAppUpdateNotification_status_kind_createdAt_idx"
  ON "WhatsAppUpdateNotification"("status", "kind", "createdAt");
