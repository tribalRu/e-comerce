-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ForwarderAddress" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "forwarderId" TEXT NOT NULL,
    "country" TEXT NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "firstName" TEXT NOT NULL DEFAULT '',
    "lastName" TEXT NOT NULL DEFAULT '',
    "city" TEXT NOT NULL DEFAULT '',
    "line1" TEXT NOT NULL DEFAULT '',
    "line2" TEXT NOT NULL DEFAULT '',
    "zip" TEXT NOT NULL DEFAULT '',
    "state" TEXT NOT NULL DEFAULT '',
    "workDays" TEXT NOT NULL DEFAULT '',
    "workTimeFrom" TEXT NOT NULL DEFAULT '',
    "workTimeTo" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL DEFAULT '',
    "recipient" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ForwarderAddress_forwarderId_fkey" FOREIGN KEY ("forwarderId") REFERENCES "Forwarder" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_ForwarderAddress" ("address", "city", "country", "createdAt", "firstName", "forwarderId", "id", "isDefault", "label", "lastName", "line1", "line2", "phone", "recipient", "state", "zip") SELECT "address", "city", "country", "createdAt", "firstName", "forwarderId", "id", "isDefault", "label", "lastName", "line1", "line2", "phone", "recipient", "state", "zip" FROM "ForwarderAddress";
DROP TABLE "ForwarderAddress";
ALTER TABLE "new_ForwarderAddress" RENAME TO "ForwarderAddress";
CREATE INDEX "ForwarderAddress_forwarderId_idx" ON "ForwarderAddress"("forwarderId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
