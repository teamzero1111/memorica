ALTER TABLE "Wedding"
  ADD COLUMN "hostApprovalWhatsApp" TEXT,
  ADD COLUMN "hostApprovalOptedInAt" TIMESTAMP(3),
  ADD COLUMN "hostApprovalLastAttemptAt" TIMESTAMP(3);
