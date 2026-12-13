CREATE TABLE "WhatsAppContactTest" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "weddingId" TEXT NOT NULL,
  "codeHash" TEXT NOT NULL,
  "senderHash" TEXT NOT NULL,
  "phoneNumberId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "linkedAt" TIMESTAMP(3),
  CONSTRAINT "WhatsAppContactTest_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "WhatsAppContactTestReceipt" (
  "id" TEXT NOT NULL,
  "testId" TEXT NOT NULL,
  "messageId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "skipped" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WhatsAppContactTestReceipt_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "WhatsAppContactTestContact" (
  "id" TEXT NOT NULL,
  "testId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "phone" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "WhatsAppContactTestContact_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WhatsAppContactTest_userId_key" ON "WhatsAppContactTest"("userId");
CREATE UNIQUE INDEX "WhatsAppContactTest_codeHash_key" ON "WhatsAppContactTest"("codeHash");
CREATE UNIQUE INDEX "WhatsAppContactTest_senderHash_key" ON "WhatsAppContactTest"("senderHash");
CREATE INDEX "WhatsAppContactTest_expiresAt_idx" ON "WhatsAppContactTest"("expiresAt");
CREATE UNIQUE INDEX "WhatsAppContactTestReceipt_messageId_key" ON "WhatsAppContactTestReceipt"("messageId");
CREATE INDEX "WhatsAppContactTestReceipt_testId_idx" ON "WhatsAppContactTestReceipt"("testId");
CREATE UNIQUE INDEX "WhatsAppContactTestContact_testId_phone_key" ON "WhatsAppContactTestContact"("testId", "phone");
ALTER TABLE "WhatsAppContactTest" ADD CONSTRAINT "WhatsAppContactTest_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WhatsAppContactTest" ADD CONSTRAINT "WhatsAppContactTest_weddingId_fkey" FOREIGN KEY ("weddingId") REFERENCES "Wedding"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WhatsAppContactTestReceipt" ADD CONSTRAINT "WhatsAppContactTestReceipt_testId_fkey" FOREIGN KEY ("testId") REFERENCES "WhatsAppContactTest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WhatsAppContactTestContact" ADD CONSTRAINT "WhatsAppContactTestContact_testId_fkey" FOREIGN KEY ("testId") REFERENCES "WhatsAppContactTest"("id") ON DELETE CASCADE ON UPDATE CASCADE;
