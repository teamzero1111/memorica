-- Add organizer attribution without guessing who added historical guests.
ALTER TABLE "Guest" ADD COLUMN "addedByUserId" TEXT;
CREATE INDEX "Guest_weddingId_addedByUserId_idx" ON "Guest"("weddingId", "addedByUserId");
ALTER TABLE "Guest" ADD CONSTRAINT "Guest_addedByUserId_fkey" FOREIGN KEY ("addedByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Existing role invites keep their previous behavior. New co-admin invites require acceptance.
ALTER TABLE "EventRoleInvite"
  ADD COLUMN "requiresAcceptance" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "coAdminKey" TEXT,
  ADD COLUMN "acceptTokenHash" TEXT,
  ADD COLUMN "expiresAt" TIMESTAMP(3),
  ADD COLUMN "acceptedAt" TIMESTAMP(3),
  ADD COLUMN "emailStatus" TEXT NOT NULL DEFAULT 'not_sent',
  ADD COLUMN "emailMessageId" TEXT,
  ADD COLUMN "emailAttemptId" TEXT,
  ADD COLUMN "emailLastAttemptAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "EventRoleInvite_coAdminKey_key" ON "EventRoleInvite"("coAdminKey");
CREATE UNIQUE INDEX "EventRoleInvite_acceptTokenHash_key" ON "EventRoleInvite"("acceptTokenHash");
