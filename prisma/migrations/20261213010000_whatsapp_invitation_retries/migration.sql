-- AlterTable
ALTER TABLE "WhatsAppInvitation" ADD COLUMN     "authorizedByUserId" TEXT,
ADD COLUMN     "autoRetryEnabled" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "errorCode" INTEGER,
ADD COLUMN     "nextRetryAt" TIMESTAMP(3),
ADD COLUMN     "retryCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "retryStoppedReason" TEXT,
ADD COLUMN     "senderPhoneNumberId" TEXT,
ADD COLUMN     "templateLanguage" TEXT,
ADD COLUMN     "templateName" TEXT;

-- Freeze the recorded failure time before retry scheduling can update updatedAt.
-- Existing invitations remain opted out of automatic retries until an organizer
-- explicitly enables them; this migration schedules no outbound messages.
UPDATE "WhatsAppInvitation" SET "statusAt" = "updatedAt"
WHERE "status" = 'failed' AND "statusAt" IS NULL;

-- CreateTable
CREATE TABLE "WhatsAppInvitationAttempt" (
    "id" TEXT NOT NULL,
    "invitationId" TEXT NOT NULL,
    "attemptToken" TEXT NOT NULL,
    "messageId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'sending',
    "errorCode" INTEGER,
    "error" TEXT,
    "statusAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WhatsAppInvitationAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppRecipientState" (
    "senderPhoneNumberId" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "blockedUntil" TIMESTAMP(3),
    "optedOut" BOOLEAN NOT NULL DEFAULT false,
    "inFlightToken" TEXT,
    "inFlightUntil" TIMESTAMP(3),

    CONSTRAINT "WhatsAppRecipientState_pkey" PRIMARY KEY ("senderPhoneNumberId","recipient")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppInvitationAttempt_attemptToken_key" ON "WhatsAppInvitationAttempt"("attemptToken");

-- CreateIndex
CREATE INDEX "WhatsAppInvitationAttempt_messageId_idx" ON "WhatsAppInvitationAttempt"("messageId");

-- CreateIndex
CREATE INDEX "WhatsAppInvitationAttempt_invitationId_status_idx" ON "WhatsAppInvitationAttempt"("invitationId", "status");

-- CreateIndex
CREATE INDEX "WhatsAppInvitation_autoRetryEnabled_nextRetryAt_idx" ON "WhatsAppInvitation"("autoRetryEnabled", "nextRetryAt");

-- CreateIndex
CREATE INDEX "WhatsAppInvitation_recipient_status_idx" ON "WhatsAppInvitation"("recipient", "status");

-- AddForeignKey
ALTER TABLE "WhatsAppInvitation" ADD CONSTRAINT "WhatsAppInvitation_authorizedByUserId_fkey" FOREIGN KEY ("authorizedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppInvitationAttempt" ADD CONSTRAINT "WhatsAppInvitationAttempt_invitationId_fkey" FOREIGN KEY ("invitationId") REFERENCES "WhatsAppInvitation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

