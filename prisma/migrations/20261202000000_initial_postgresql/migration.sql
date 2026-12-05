-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "googleSub" TEXT,
    "avatarImage" BYTEA,
    "avatarMime" TEXT,
    "avatarUrl" TEXT,
    "accountStatus" TEXT NOT NULL DEFAULT 'verified',
    "onboardingCompleted" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OtpVerification" (
    "id" TEXT NOT NULL,
    "identifier" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "consumedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OtpVerification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Wedding" (
    "id" TEXT NOT NULL,
    "eventType" TEXT NOT NULL DEFAULT 'Wedding',
    "otherEventType" TEXT NOT NULL DEFAULT '',
    "moodTheme" TEXT NOT NULL DEFAULT 'emerald',
    "setupDetails" TEXT NOT NULL DEFAULT '{}',
    "slug" TEXT NOT NULL,
    "ownerUserId" TEXT NOT NULL,
    "eventTitle" TEXT NOT NULL,
    "coupleNames" TEXT NOT NULL,
    "date" TIMESTAMP(3) NOT NULL,
    "endDate" TIMESTAMP(3),
    "venue" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Wedding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Guest" (
    "invitationKey" TEXT NOT NULL DEFAULT 'overall',
    "id" TEXT NOT NULL,
    "weddingId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "guestGroup" TEXT NOT NULL DEFAULT 'general',
    "partySize" INTEGER NOT NULL DEFAULT 1,
    "inviteToken" TEXT NOT NULL,
    "invitationStatus" TEXT NOT NULL DEFAULT 'not_shared',
    "rsvpStatus" TEXT NOT NULL DEFAULT 'pending',
    "rsvpNote" TEXT,
    "rsvpUpdatedAt" TIMESTAMP(3),
    "plannedArrival" TIMESTAMP(3),
    "plannedDeparture" TIMESTAMP(3),
    "sharePlannedDates" BOOLEAN NOT NULL DEFAULT true,
    "linkedUserId" TEXT,
    "source" TEXT NOT NULL DEFAULT 'manual',
    "hasConflict" BOOLEAN NOT NULL DEFAULT false,
    "conflictReason" TEXT,
    "conflictIncomingName" TEXT,
    "conflictIncomingEmail" TEXT,
    "conflictIncomingPhone" TEXT,
    "conflictIncomingRsvp" TEXT,
    "conflictIncomingNote" TEXT,
    "conflictDuplicateGuestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Guest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventUpdate" (
    "id" TEXT NOT NULL,
    "weddingId" TEXT NOT NULL,
    "authorUserId" TEXT NOT NULL,
    "textContent" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'announcement',
    "isPinned" BOOLEAN NOT NULL DEFAULT false,
    "publicationStatus" TEXT NOT NULL DEFAULT 'published',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventUpdate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventMembership" (
    "id" TEXT NOT NULL,
    "weddingId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" TEXT NOT NULL DEFAULT 'guest',
    "membershipStatus" TEXT NOT NULL DEFAULT 'active',
    "linkedGuestId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventMembership_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnalyticsEvent" (
    "id" TEXT NOT NULL,
    "weddingId" TEXT,
    "eventType" TEXT NOT NULL,
    "actorRole" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "metadataJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnalyticsEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventAsset" (
    "id" TEXT NOT NULL,
    "weddingId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'setup',
    "storageUrl" TEXT,
    "data" BYTEA NOT NULL,

    CONSTRAINT "EventAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WhatsAppInvitation" (
    "id" TEXT NOT NULL,
    "guestId" TEXT NOT NULL,
    "invitationKey" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "consentAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'sending',
    "messageId" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WhatsAppInvitation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "EventRoleInvite" (
    "id" TEXT NOT NULL,
    "weddingId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT,
    "phone" TEXT,
    "role" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "invitedByUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EventRoleInvite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialPost" (
    "id" TEXT NOT NULL,
    "weddingId" TEXT NOT NULL,
    "authorUserId" TEXT NOT NULL,
    "space" TEXT NOT NULL DEFAULT 'social',
    "kind" TEXT NOT NULL DEFAULT 'moment',
    "content" TEXT NOT NULL,
    "mediaAssetId" TEXT,
    "isPinned" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SocialPost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialComment" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "authorUserId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialComment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SocialReaction" (
    "id" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "emoji" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SocialReaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SharedPhoto" (
    "id" TEXT NOT NULL,
    "weddingId" TEXT NOT NULL,
    "uploaderUserId" TEXT NOT NULL,
    "albumName" TEXT NOT NULL DEFAULT 'All Memories',
    "caption" TEXT,
    "assetId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SharedPhoto_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FamilyPoll" (
    "id" TEXT NOT NULL,
    "weddingId" TEXT NOT NULL,
    "creatorUserId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'other',
    "allowMultiple" BOOLEAN NOT NULL DEFAULT false,
    "isClosed" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FamilyPoll_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FamilyPollOption" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "FamilyPollOption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FamilyPollVote" (
    "id" TEXT NOT NULL,
    "pollId" TEXT NOT NULL,
    "optionId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FamilyPollVote_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FamilyTask" (
    "id" TEXT NOT NULL,
    "weddingId" TEXT NOT NULL,
    "creatorUserId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "assigneeName" TEXT,
    "category" TEXT NOT NULL DEFAULT 'other',
    "status" TEXT NOT NULL DEFAULT 'todo',
    "dueDate" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FamilyTask_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BudgetItem" (
    "id" TEXT NOT NULL,
    "weddingId" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'other',
    "title" TEXT NOT NULL,
    "estimatedAmount" INTEGER NOT NULL DEFAULT 0,
    "actualAmount" INTEGER NOT NULL DEFAULT 0,
    "paidAmount" INTEGER NOT NULL DEFAULT 0,
    "paidBy" TEXT,
    "paymentStatus" TEXT NOT NULL DEFAULT 'planned',
    "dueDate" TIMESTAMP(3),
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BudgetItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VendorBooking" (
    "id" TEXT NOT NULL,
    "weddingId" TEXT NOT NULL,
    "category" TEXT NOT NULL DEFAULT 'other',
    "vendorName" TEXT NOT NULL,
    "contactName" TEXT,
    "contactPhone" TEXT,
    "status" TEXT NOT NULL DEFAULT 'shortlisted',
    "totalAmount" INTEGER NOT NULL DEFAULT 0,
    "advancePaid" INTEGER NOT NULL DEFAULT 0,
    "balanceDueDate" TIMESTAMP(3),
    "eventDay" TEXT,
    "notes" TEXT,
    "receiptAssetId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VendorBooking_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE UNIQUE INDEX "User_phone_key" ON "User"("phone");

-- CreateIndex
CREATE UNIQUE INDEX "User_googleSub_key" ON "User"("googleSub");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "OtpVerification_identifier_channel_idx" ON "OtpVerification"("identifier", "channel");

-- CreateIndex
CREATE UNIQUE INDEX "Wedding_slug_key" ON "Wedding"("slug");

-- CreateIndex
CREATE INDEX "Wedding_ownerUserId_idx" ON "Wedding"("ownerUserId");

-- CreateIndex
CREATE UNIQUE INDEX "Guest_inviteToken_key" ON "Guest"("inviteToken");

-- CreateIndex
CREATE INDEX "Guest_weddingId_idx" ON "Guest"("weddingId");

-- CreateIndex
CREATE INDEX "Guest_weddingId_email_idx" ON "Guest"("weddingId", "email");

-- CreateIndex
CREATE INDEX "Guest_weddingId_phone_idx" ON "Guest"("weddingId", "phone");

-- CreateIndex
CREATE INDEX "Guest_linkedUserId_idx" ON "Guest"("linkedUserId");

-- CreateIndex
CREATE INDEX "EventUpdate_weddingId_publicationStatus_createdAt_idx" ON "EventUpdate"("weddingId", "publicationStatus", "createdAt");

-- CreateIndex
CREATE INDEX "EventMembership_userId_idx" ON "EventMembership"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "EventMembership_weddingId_userId_key" ON "EventMembership"("weddingId", "userId");

-- CreateIndex
CREATE INDEX "AnalyticsEvent_weddingId_createdAt_idx" ON "AnalyticsEvent"("weddingId", "createdAt");

-- CreateIndex
CREATE INDEX "AnalyticsEvent_eventType_idx" ON "AnalyticsEvent"("eventType");

-- CreateIndex
CREATE INDEX "EventAsset_weddingId_idx" ON "EventAsset"("weddingId");

-- CreateIndex
CREATE UNIQUE INDEX "WhatsAppInvitation_guestId_invitationKey_key" ON "WhatsAppInvitation"("guestId", "invitationKey");

-- CreateIndex
CREATE INDEX "EventRoleInvite_weddingId_status_idx" ON "EventRoleInvite"("weddingId", "status");

-- CreateIndex
CREATE INDEX "EventRoleInvite_email_idx" ON "EventRoleInvite"("email");

-- CreateIndex
CREATE INDEX "EventRoleInvite_phone_idx" ON "EventRoleInvite"("phone");

-- CreateIndex
CREATE INDEX "SocialPost_weddingId_space_createdAt_idx" ON "SocialPost"("weddingId", "space", "createdAt");

-- CreateIndex
CREATE INDEX "SocialComment_postId_createdAt_idx" ON "SocialComment"("postId", "createdAt");

-- CreateIndex
CREATE INDEX "SocialReaction_postId_idx" ON "SocialReaction"("postId");

-- CreateIndex
CREATE UNIQUE INDEX "SocialReaction_postId_userId_emoji_key" ON "SocialReaction"("postId", "userId", "emoji");

-- CreateIndex
CREATE INDEX "SharedPhoto_weddingId_albumName_createdAt_idx" ON "SharedPhoto"("weddingId", "albumName", "createdAt");

-- CreateIndex
CREATE INDEX "FamilyPoll_weddingId_createdAt_idx" ON "FamilyPoll"("weddingId", "createdAt");

-- CreateIndex
CREATE INDEX "FamilyPollOption_pollId_sortOrder_idx" ON "FamilyPollOption"("pollId", "sortOrder");

-- CreateIndex
CREATE INDEX "FamilyPollVote_pollId_idx" ON "FamilyPollVote"("pollId");

-- CreateIndex
CREATE UNIQUE INDEX "FamilyPollVote_pollId_optionId_userId_key" ON "FamilyPollVote"("pollId", "optionId", "userId");

-- CreateIndex
CREATE INDEX "FamilyTask_weddingId_status_idx" ON "FamilyTask"("weddingId", "status");

-- CreateIndex
CREATE INDEX "BudgetItem_weddingId_category_idx" ON "BudgetItem"("weddingId", "category");

-- CreateIndex
CREATE INDEX "VendorBooking_weddingId_status_idx" ON "VendorBooking"("weddingId", "status");

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Wedding" ADD CONSTRAINT "Wedding_ownerUserId_fkey" FOREIGN KEY ("ownerUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Guest" ADD CONSTRAINT "Guest_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "Wedding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Guest" ADD CONSTRAINT "Guest_linkedUserId_fkey" FOREIGN KEY ("linkedUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventUpdate" ADD CONSTRAINT "EventUpdate_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "Wedding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventUpdate" ADD CONSTRAINT "EventUpdate_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventMembership" ADD CONSTRAINT "EventMembership_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "Wedding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventMembership" ADD CONSTRAINT "EventMembership_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalyticsEvent" ADD CONSTRAINT "AnalyticsEvent_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "Wedding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventAsset" ADD CONSTRAINT "EventAsset_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "Wedding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WhatsAppInvitation" ADD CONSTRAINT "WhatsAppInvitation_guestId_fkey" FOREIGN KEY ("guestId") REFERENCES "Guest"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventRoleInvite" ADD CONSTRAINT "EventRoleInvite_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "Wedding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "EventRoleInvite" ADD CONSTRAINT "EventRoleInvite_invitedByUserId_fkey" FOREIGN KEY ("invitedByUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialPost" ADD CONSTRAINT "SocialPost_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "Wedding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialPost" ADD CONSTRAINT "SocialPost_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialComment" ADD CONSTRAINT "SocialComment_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SocialPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialComment" ADD CONSTRAINT "SocialComment_authorUserId_fkey" FOREIGN KEY ("authorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialReaction" ADD CONSTRAINT "SocialReaction_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SocialPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SocialReaction" ADD CONSTRAINT "SocialReaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SharedPhoto" ADD CONSTRAINT "SharedPhoto_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "Wedding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SharedPhoto" ADD CONSTRAINT "SharedPhoto_uploaderUserId_fkey" FOREIGN KEY ("uploaderUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyPoll" ADD CONSTRAINT "FamilyPoll_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "Wedding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyPoll" ADD CONSTRAINT "FamilyPoll_creatorUserId_fkey" FOREIGN KEY ("creatorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyPollOption" ADD CONSTRAINT "FamilyPollOption_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "FamilyPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyPollVote" ADD CONSTRAINT "FamilyPollVote_pollId_fkey" FOREIGN KEY ("pollId") REFERENCES "FamilyPoll"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyPollVote" ADD CONSTRAINT "FamilyPollVote_optionId_fkey" FOREIGN KEY ("optionId") REFERENCES "FamilyPollOption"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyPollVote" ADD CONSTRAINT "FamilyPollVote_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyTask" ADD CONSTRAINT "FamilyTask_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "Wedding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FamilyTask" ADD CONSTRAINT "FamilyTask_creatorUserId_fkey" FOREIGN KEY ("creatorUserId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BudgetItem" ADD CONSTRAINT "BudgetItem_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "Wedding"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VendorBooking" ADD CONSTRAINT "VendorBooking_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "Wedding"("id") ON DELETE CASCADE ON UPDATE CASCADE;
