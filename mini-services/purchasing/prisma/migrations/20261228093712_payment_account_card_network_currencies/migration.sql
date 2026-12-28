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
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_PaymentAccount" ("accountId", "comment", "createdAt", "currency", "id", "isEnabled", "kind", "name") SELECT "accountId", "comment", "createdAt", "currency", "id", "isEnabled", "kind", "name" FROM "PaymentAccount";
DROP TABLE "PaymentAccount";
ALTER TABLE "new_PaymentAccount" RENAME TO "PaymentAccount";
CREATE UNIQUE INDEX "PaymentAccount_name_key" ON "PaymentAccount"("name");
-- Существующим инструментам: список валют из прежнего одиночного поля
UPDATE "PaymentAccount"
SET "currencies" = UPPER("currency")
WHERE "currencies" = '';
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
