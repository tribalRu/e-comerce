-- AlterTable
ALTER TABLE "PurchaseOrder" ADD COLUMN "shippedAt" DATETIME;

-- CreateTable
CREATE TABLE "OrderDeliveryEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "purchaseOrderId" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'email',
    "status" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "trackingNumber" TEXT NOT NULL DEFAULT '',
    "carrier" TEXT NOT NULL DEFAULT '',
    "occurredAt" DATETIME NOT NULL,
    "dedupeKey" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OrderDeliveryEvent_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "MailMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "messageId" TEXT NOT NULL,
    "fromAddress" TEXT NOT NULL DEFAULT '',
    "subject" TEXT NOT NULL DEFAULT '',
    "receivedAt" DATETIME,
    "processedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outcome" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "purchaseOrderId" TEXT
);

-- CreateIndex
CREATE UNIQUE INDEX "OrderDeliveryEvent_dedupeKey_key" ON "OrderDeliveryEvent"("dedupeKey");
CREATE INDEX "OrderDeliveryEvent_purchaseOrderId_occurredAt_idx" ON "OrderDeliveryEvent"("purchaseOrderId", "occurredAt");
CREATE UNIQUE INDEX "MailMessage_messageId_key" ON "MailMessage"("messageId");
CREATE INDEX "MailMessage_receivedAt_idx" ON "MailMessage"("receivedAt");
