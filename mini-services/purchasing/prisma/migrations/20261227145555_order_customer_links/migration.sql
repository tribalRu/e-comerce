-- AlterTable
ALTER TABLE "PurchaseOrder" ADD COLUMN "orderItemId" TEXT;
ALTER TABLE "PurchaseOrder" ADD COLUMN "orderNumber" TEXT;
ALTER TABLE "PurchaseOrder" ADD COLUMN "userId" TEXT;

-- CreateIndex
CREATE INDEX "PurchaseOrder_userId_idx" ON "PurchaseOrder"("userId");
