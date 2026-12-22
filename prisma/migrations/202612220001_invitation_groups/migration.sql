ALTER TABLE "Guest" ADD COLUMN "rsvpInvitationCardId" TEXT, ADD COLUMN "invitationGroupId" TEXT;
ALTER TABLE "SocialPost" ADD COLUMN "invitationGroupId" TEXT;
ALTER TABLE "EventUpdate" ADD COLUMN "invitationGroupId" TEXT;
ALTER TABLE "EventAsset" ADD COLUMN "socialUploaderId" TEXT;

CREATE INDEX "Guest_weddingId_invitationGroupId_idx" ON "Guest"("weddingId", "invitationGroupId");
CREATE INDEX "SocialPost_weddingId_invitationGroupId_idx" ON "SocialPost"("weddingId", "invitationGroupId");
CREATE INDEX "SocialPost_mediaAssetId_idx" ON "SocialPost"("mediaAssetId");

ALTER TABLE "Guest" ADD CONSTRAINT "Guest_invitationGroupId_fkey" FOREIGN KEY ("invitationGroupId") REFERENCES "InvitationCard"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "SocialPost" ADD CONSTRAINT "SocialPost_invitationGroupId_fkey" FOREIGN KEY ("invitationGroupId") REFERENCES "InvitationCard"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
ALTER TABLE "EventUpdate" ADD CONSTRAINT "EventUpdate_invitationGroupId_fkey" FOREIGN KEY ("invitationGroupId") REFERENCES "InvitationCard"("id") ON DELETE NO ACTION ON UPDATE CASCADE;
