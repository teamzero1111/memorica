ALTER TABLE "WhatsAppInvitation" ADD COLUMN "attemptToken" TEXT,
ADD COLUMN "statusAt" TIMESTAMP(3);

CREATE UNIQUE INDEX "WhatsAppInvitation_attemptToken_key" ON "WhatsAppInvitation"("attemptToken");
CREATE INDEX "WhatsAppInvitation_messageId_idx" ON "WhatsAppInvitation"("messageId");
