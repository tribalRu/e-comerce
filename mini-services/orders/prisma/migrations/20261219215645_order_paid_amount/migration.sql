-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Order" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT,
    "number" TEXT NOT NULL,
    "cartId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "address" TEXT,
    "addressRegion" TEXT NOT NULL DEFAULT '',
    "addressCity" TEXT NOT NULL DEFAULT '',
    "addressStreet" TEXT NOT NULL DEFAULT '',
    "addressLine2" TEXT NOT NULL DEFAULT '',
    "postalCode" TEXT NOT NULL DEFAULT '',
    "pointId" TEXT,
    "delivery" TEXT NOT NULL DEFAULT 'courier',
    "payment" TEXT NOT NULL DEFAULT 'card',
    "carrier" TEXT NOT NULL DEFAULT '',
    "prepaymentExpected" INTEGER NOT NULL DEFAULT 0,
    "paidAmount" INTEGER NOT NULL DEFAULT 0,
    "comment" TEXT,
    "total" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'new',
    "idempotencyKey" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_Order" ("address", "addressCity", "addressLine2", "addressRegion", "addressStreet", "carrier", "cartId", "comment", "createdAt", "customerName", "delivery", "email", "id", "idempotencyKey", "number", "payment", "phone", "pointId", "postalCode", "prepaymentExpected", "status", "total", "userId") SELECT "address", "addressCity", "addressLine2", "addressRegion", "addressStreet", "carrier", "cartId", "comment", "createdAt", "customerName", "delivery", "email", "id", "idempotencyKey", "number", "payment", "phone", "pointId", "postalCode", "prepaymentExpected", "status", "total", "userId" FROM "Order";
DROP TABLE "Order";
ALTER TABLE "new_Order" RENAME TO "Order";
CREATE UNIQUE INDEX "Order_number_key" ON "Order"("number");
CREATE UNIQUE INDEX "Order_idempotencyKey_key" ON "Order"("idempotencyKey");
CREATE INDEX "Order_userId_idx" ON "Order"("userId");
CREATE INDEX "Order_status_idx" ON "Order"("status");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
