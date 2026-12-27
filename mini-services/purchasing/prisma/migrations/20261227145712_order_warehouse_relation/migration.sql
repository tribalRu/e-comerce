-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_PurchaseOrder" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "number" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "userId" TEXT,
    "orderNumber" TEXT,
    "orderItemId" TEXT,
    "supplierAddressId" TEXT,
    "warehouseId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "subtotalUSD" INTEGER NOT NULL DEFAULT 0,
    "shippingUSD" INTEGER NOT NULL DEFAULT 0,
    "totalUSD" INTEGER NOT NULL DEFAULT 0,
    "paidUSD" INTEGER NOT NULL DEFAULT 0,
    "exchangeRate" REAL,
    "exchangeRateSource" TEXT,
    "orderedAt" DATETIME,
    "paidAt" DATETIME,
    "expectedAt" DATETIME,
    "receivedAt" DATETIME,
    "comment" TEXT NOT NULL DEFAULT '',
    "idempotencyKey" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "PurchaseOrder_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "PurchaseOrder_supplierAddressId_fkey" FOREIGN KEY ("supplierAddressId") REFERENCES "SupplierAddress" ("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "PurchaseOrder_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "Warehouse" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);
INSERT INTO "new_PurchaseOrder" ("comment", "createdAt", "currency", "exchangeRate", "exchangeRateSource", "expectedAt", "id", "idempotencyKey", "number", "orderItemId", "orderNumber", "orderedAt", "paidAt", "paidUSD", "receivedAt", "shippingUSD", "status", "subtotalUSD", "supplierAddressId", "supplierId", "totalUSD", "updatedAt", "userId", "warehouseId") SELECT "comment", "createdAt", "currency", "exchangeRate", "exchangeRateSource", "expectedAt", "id", "idempotencyKey", "number", "orderItemId", "orderNumber", "orderedAt", "paidAt", "paidUSD", "receivedAt", "shippingUSD", "status", "subtotalUSD", "supplierAddressId", "supplierId", "totalUSD", "updatedAt", "userId", "warehouseId" FROM "PurchaseOrder";
DROP TABLE "PurchaseOrder";
ALTER TABLE "new_PurchaseOrder" RENAME TO "PurchaseOrder";
CREATE UNIQUE INDEX "PurchaseOrder_number_key" ON "PurchaseOrder"("number");
CREATE UNIQUE INDEX "PurchaseOrder_idempotencyKey_key" ON "PurchaseOrder"("idempotencyKey");
CREATE INDEX "PurchaseOrder_supplierId_idx" ON "PurchaseOrder"("supplierId");
CREATE INDEX "PurchaseOrder_userId_idx" ON "PurchaseOrder"("userId");
CREATE INDEX "PurchaseOrder_status_idx" ON "PurchaseOrder"("status");
CREATE INDEX "PurchaseOrder_createdAt_idx" ON "PurchaseOrder"("createdAt");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
