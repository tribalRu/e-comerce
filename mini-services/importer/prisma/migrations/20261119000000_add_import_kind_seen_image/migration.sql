-- AlterTable: тип импорта (import | refresh)
ALTER TABLE "Import" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'import';

-- CreateTable: исходные URL уже обработанных картинок
CREATE TABLE "SeenImage" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "productId" INTEGER NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE INDEX "Import_kind_idx" ON "Import"("kind");

-- CreateIndex
CREATE INDEX "SeenImage_productId_idx" ON "SeenImage"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "SeenImage_productId_sourceUrl_key" ON "SeenImage"("productId", "sourceUrl");
