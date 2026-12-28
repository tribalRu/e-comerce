-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Payment" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "purchaseOrderId" TEXT NOT NULL,
    "amountUSD" INTEGER NOT NULL,
    "exchangeRate" REAL,
    "exchangeRateSource" TEXT,
    "amountRUB" INTEGER NOT NULL DEFAULT 0,
    "paymentMethod" TEXT NOT NULL DEFAULT 'card',
    "accountName" TEXT NOT NULL DEFAULT '',
    "accountId" TEXT NOT NULL DEFAULT '',
    "paymentAccountId" TEXT,
    "transactionId" TEXT NOT NULL DEFAULT '',
    "paidAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "comment" TEXT NOT NULL DEFAULT '',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Payment_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "Payment_paymentAccountId_fkey" FOREIGN KEY ("paymentAccountId") REFERENCES "PaymentAccount" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Payment" ("accountId", "accountName", "amountRUB", "amountUSD", "comment", "createdAt", "exchangeRate", "exchangeRateSource", "id", "paidAt", "paymentMethod", "purchaseOrderId", "transactionId") SELECT "accountId", "accountName", "amountRUB", "amountUSD", "comment", "createdAt", "exchangeRate", "exchangeRateSource", "id", "paidAt", "paymentMethod", "purchaseOrderId", "transactionId" FROM "Payment";
DROP TABLE "Payment";
ALTER TABLE "new_Payment" RENAME TO "Payment";
UPDATE "Payment"
SET "paymentAccountId" = (
    SELECT "id" FROM "PaymentAccount"
    WHERE "PaymentAccount"."name" = "Payment"."accountName"
    LIMIT 1
)
WHERE "paymentAccountId" IS NULL AND "accountName" <> '';
CREATE INDEX "Payment_purchaseOrderId_idx" ON "Payment"("purchaseOrderId");
CREATE INDEX "Payment_paymentAccountId_idx" ON "Payment"("paymentAccountId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
