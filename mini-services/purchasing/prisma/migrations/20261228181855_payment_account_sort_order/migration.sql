-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_PaymentAccount" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'card',
    "cardNetwork" TEXT NOT NULL DEFAULT '',
    "accountId" TEXT NOT NULL DEFAULT '',
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "currencies" TEXT NOT NULL DEFAULT '',
    "isEnabled" BOOLEAN NOT NULL DEFAULT true,
    "comment" TEXT NOT NULL DEFAULT '',
    "cardImage" TEXT NOT NULL DEFAULT '',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_PaymentAccount" ("accountId", "cardImage", "cardNetwork", "comment", "createdAt", "currencies", "currency", "id", "isEnabled", "kind", "name") SELECT "accountId", "cardImage", "cardNetwork", "comment", "createdAt", "currencies", "currency", "id", "isEnabled", "kind", "name" FROM "PaymentAccount";
DROP TABLE "PaymentAccount";
ALTER TABLE "new_PaymentAccount" RENAME TO "PaymentAccount";
UPDATE "PaymentAccount"
SET "sortOrder" = (
    SELECT COUNT(*) FROM "PaymentAccount" AS "p2"
    WHERE "p2"."name" < "PaymentAccount"."name"
);
CREATE UNIQUE INDEX "PaymentAccount_name_key" ON "PaymentAccount"("name");
CREATE INDEX "PaymentAccount_sortOrder_idx" ON "PaymentAccount"("sortOrder");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
