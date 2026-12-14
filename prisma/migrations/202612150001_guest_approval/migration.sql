ALTER TABLE "Guest"
 ADD COLUMN "accessStatus" TEXT NOT NULL DEFAULT 'pending',
 ADD COLUMN "accessRequestedAt" TIMESTAMP(3),
 ADD COLUMN "accessReviewedAt" TIMESTAMP(3),
 ADD COLUMN "accessReviewedByUserId" TEXT,
 ADD COLUMN "approvalVersion" INTEGER NOT NULL DEFAULT 0,
 ADD COLUMN "whatsappConsentAt" TIMESTAMP(3),
 ADD COLUMN "whatsappConsentPhone" TEXT;
-- Preserve access for accounts already linked before this feature. Unclaimed
-- invitations and every new guest stay pending until an organizer decides.
UPDATE "Guest" SET "accessStatus" = 'approved' WHERE "linkedUserId" IS NOT NULL AND "rsvpStatus" = 'yes';
CREATE INDEX "Guest_weddingId_accessStatus_rsvpStatus_idx" ON "Guest"("weddingId", "accessStatus", "rsvpStatus");
CREATE TABLE "GuestApprovalNotification" (
 "id" TEXT NOT NULL, "guestId" TEXT NOT NULL, "approvalVersion" INTEGER NOT NULL,
 "recipient" TEXT NOT NULL, "consentAt" TIMESTAMP(3) NOT NULL,
 "senderPhoneNumberId" TEXT NOT NULL, "templateName" TEXT NOT NULL, "templateLanguage" TEXT NOT NULL,
 "status" TEXT NOT NULL DEFAULT 'queued', "messageId" TEXT, "attemptToken" TEXT,
 "statusAt" TIMESTAMP(3), "error" TEXT,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 "updatedAt" TIMESTAMP(3) NOT NULL,
 CONSTRAINT "GuestApprovalNotification_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "GuestApprovalNotification_messageId_key" ON "GuestApprovalNotification"("messageId");
CREATE UNIQUE INDEX "GuestApprovalNotification_attemptToken_key" ON "GuestApprovalNotification"("attemptToken");
CREATE UNIQUE INDEX "GuestApprovalNotification_guestId_approvalVersion_key" ON "GuestApprovalNotification"("guestId", "approvalVersion");
CREATE INDEX "GuestApprovalNotification_status_createdAt_idx" ON "GuestApprovalNotification"("status", "createdAt");
ALTER TABLE "GuestApprovalNotification" ADD CONSTRAINT "GuestApprovalNotification_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
