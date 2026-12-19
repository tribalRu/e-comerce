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
    "comment" TEXT,
    "total" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'new',
    "idempotencyKey" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO "new_Order" ("address", "addressCity", "addressLine2", "addressRegion", "addressStreet", "carrier", "cartId", "comment", "createdAt", "customerName", "delivery", "email", "id", "idempotencyKey", "number", "payment", "phone", "pointId", "postalCode", "status", "total", "userId") SELECT "address", "addressCity", "addressLine2", "addressRegion", "addressStreet", "carrier", "cartId", "comment", "createdAt", "customerName", "delivery", "email", "id", "idempotencyKey", "number", "payment", "phone", "pointId", "postalCode", "status", "total", "userId" FROM "Order";
DROP TABLE "Order";
ALTER TABLE "new_Order" RENAME TO "Order";
CREATE UNIQUE INDEX "Order_number_key" ON "Order"("number");
CREATE UNIQUE INDEX "Order_idempotencyKey_key" ON "Order"("idempotencyKey");
CREATE INDEX "Order_userId_idx" ON "Order"("userId");
CREATE INDEX "Order_status_idx" ON "Order"("status");
CREATE TABLE "new_OrderItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "productId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "nameOriginal" TEXT NOT NULL DEFAULT '',
    "sourceCodes" TEXT NOT NULL DEFAULT '',
    "prepaymentAmount" INTEGER NOT NULL DEFAULT 0,
    "price" INTEGER NOT NULL,
    "image" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "withShipper" BOOLEAN NOT NULL DEFAULT false,
    "shipperFee" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_OrderItem" ("id", "image", "name", "nameOriginal", "orderId", "price", "productId", "quantity", "shipperFee", "sourceCodes", "withShipper") SELECT "id", "image", "name", "nameOriginal", "orderId", "price", "productId", "quantity", "shipperFee", "sourceCodes", "withShipper" FROM "OrderItem";
DROP TABLE "OrderItem";
ALTER TABLE "new_OrderItem" RENAME TO "OrderItem";
CREATE INDEX "OrderItem_orderId_idx" ON "OrderItem"("orderId");
CREATE INDEX "OrderItem_productId_idx" ON "OrderItem"("productId");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
