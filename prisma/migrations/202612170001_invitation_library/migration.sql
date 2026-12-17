CREATE TABLE "InvitationCard" (
    "id" TEXT NOT NULL,
    "weddingId" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "target" TEXT NOT NULL DEFAULT 'overall',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "linkKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "InvitationCard_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "InvitationCard_weddingId_linkKey_key" ON "InvitationCard"("weddingId", "linkKey");
CREATE INDEX "InvitationCard_weddingId_target_idx" ON "InvitationCard"("weddingId", "target");
CREATE INDEX "InvitationCard_assetId_idx" ON "InvitationCard"("assetId");

ALTER TABLE "InvitationCard" ADD CONSTRAINT "InvitationCard_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "Wedding"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "InvitationCard" ADD CONSTRAINT "InvitationCard_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "EventAsset"("id") ON DELETE CASCADE ON UPDATE CASCADE;
