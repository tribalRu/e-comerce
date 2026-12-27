-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Supplier" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "country" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'active',
    "comment" TEXT NOT NULL DEFAULT '',
    "defaultForwarderId" TEXT,
    "defaultForwarderAddressId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Supplier_defaultForwarderId_fkey" FOREIGN KEY ("defaultForwarderId") REFERENCES "Forwarder" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "Supplier_defaultForwarderAddressId_fkey" FOREIGN KEY ("defaultForwarderAddressId") REFERENCES "ForwarderAddress" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_Supplier" ("comment", "country", "createdAt", "defaultForwarderId", "id", "name", "status", "updatedAt") SELECT "comment", "country", "createdAt", "defaultForwarderId", "id", "name", "status", "updatedAt" FROM "Supplier";
DROP TABLE "Supplier";
ALTER TABLE "new_Supplier" RENAME TO "Supplier";
CREATE UNIQUE INDEX "Supplier_name_key" ON "Supplier"("name");
CREATE INDEX "Supplier_defaultForwarderId_idx" ON "Supplier"("defaultForwarderId");
CREATE INDEX "Supplier_defaultForwarderAddressId_idx" ON "Supplier"("defaultForwarderAddressId");
-- Существующим поставщикам с форвардером — основной (первый) адрес форвардера
UPDATE "Supplier"
SET "defaultForwarderAddressId" = (
    SELECT fa."id"
    FROM "ForwarderAddress" fa
    WHERE fa."forwarderId" = "Supplier"."defaultForwarderId"
    ORDER BY fa."isDefault" DESC, fa."createdAt" ASC, fa."id" ASC
    LIMIT 1
)
WHERE "defaultForwarderId" IS NOT NULL;
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
