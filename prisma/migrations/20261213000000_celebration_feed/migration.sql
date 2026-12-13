-- AlterTable
ALTER TABLE "User" ADD COLUMN "whatsappPhone" TEXT,
ADD COLUMN "whatsappConsentAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "EventUpdate" ADD COLUMN "subEventId" TEXT;

-- AlterTable
ALTER TABLE "SocialPost" ADD COLUMN "status" TEXT NOT NULL DEFAULT 'approved',
ADD COLUMN "subEventId" TEXT,
ADD COLUMN "sourceUpdateId" TEXT;

-- CreateTable
CREATE TABLE "WhatsAppUpdateNotification" (
    "id" TEXT NOT NULL,
    "updateId" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "consentAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'sending',
    "messageId" TEXT,
    "attemptToken" TEXT,
    "statusAt" TIMESTAMP(3),
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppUpdateNotification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppUpdateNotification_attemptToken_key" ON "WhatsAppUpdateNotification"("attemptToken");

-- CreateIndex
CREATE INDEX "WhatsAppUpdateNotification_messageId_idx" ON "WhatsAppUpdateNotification"("messageId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppUpdateNotification_updateId_guestId_key" ON "WhatsAppUpdateNotification"("updateId", "guestId");

-- CreateIndex
CREATE INDEX "SocialPost_weddingId_status_createdAt_idx" ON "SocialPost"("weddingId", "status", "createdAt");

-- AddForeignKey
ALTER TABLE "SocialPost" ADD CONSTRAINT "SocialPost_sourceUpdateId_fkey" FOREIGN KEY ("sourceUpdateId") REFERENCES "EventUpdate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppUpdateNotification" ADD CONSTRAINT "WhatsAppUpdateNotification_updateId_fkey" FOREIGN KEY ("updateId") REFERENCES "EventUpdate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppUpdateNotification" ADD CONSTRAINT "WhatsAppUpdateNotification_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
