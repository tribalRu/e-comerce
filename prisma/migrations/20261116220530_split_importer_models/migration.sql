/*
  Warnings:

  - You are about to drop the `Import` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `ImportItem` table. If the table is not empty, all the data it contains will be lost.
  - You are about to alter the column `originalPrice` on the `Product` table. The data in that column could be lost. The data in that column will be cast from `Int` to `Float`.

*/
-- DropIndex
DROP INDEX "Import_createdAt_idx";

-- DropIndex
DROP INDEX "Import_status_idx";

-- DropIndex
DROP INDEX "ImportItem_importId_url_key";

-- DropIndex
DROP INDEX "ImportItem_status_idx";

-- DropIndex
DROP INDEX "ImportItem_productId_idx";

-- AlterTable
ALTER TABLE "ProductImage" ADD COLUMN "sha256" TEXT;
ALTER TABLE "ProductImage" ADD COLUMN "sourceUrl" TEXT;

-- DropTable
PRAGMA foreign_keys=off;
DROP TABLE "Import";
PRAGMA foreign_keys=on;

-- DropTable
PRAGMA foreign_keys=off;
DROP TABLE "ImportItem";
PRAGMA foreign_keys=on;

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Product" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "oldPrice" INTEGER,
    "image" TEXT NOT NULL,
    "rating" REAL NOT NULL DEFAULT 4.5,
    "reviewsCount" INTEGER NOT NULL DEFAULT 0,
    "badge" TEXT,
    "brand" TEXT NOT NULL DEFAULT 'КуклаМаркет',
    "ageMin" INTEGER NOT NULL DEFAULT 3,
    "stock" INTEGER NOT NULL DEFAULT 25,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "specs" TEXT NOT NULL DEFAULT '',
    "sourceCodes" TEXT NOT NULL DEFAULT '',
    "categoryId" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sourceUrl" TEXT,
    "sourceSite" TEXT,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "lastScrapedAt" DATETIME,
    "originalPrice" REAL,
    "originalCurrency" TEXT,
    CONSTRAINT "Product_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Product" ("ageMin", "badge", "brand", "categoryId", "createdAt", "description", "featured", "id", "image", "lastScrapedAt", "name", "oldPrice", "originalCurrency", "originalPrice", "price", "rating", "reviewsCount", "slug", "sourceCodes", "sourceSite", "sourceUrl", "specs", "status", "stock") SELECT "ageMin", "badge", "brand", "categoryId", "createdAt", "description", "featured", "id", "image", "lastScrapedAt", "name", "oldPrice", "originalCurrency", "originalPrice", "price", "rating", "reviewsCount", "slug", "sourceCodes", "sourceSite", "sourceUrl", "specs", "status", "stock" FROM "Product";
DROP TABLE "Product";
ALTER TABLE "new_Product" RENAME TO "Product";
CREATE UNIQUE INDEX "Product_slug_key" ON "Product"("slug");
CREATE UNIQUE INDEX "Product_sourceUrl_key" ON "Product"("sourceUrl");
CREATE INDEX "Product_categoryId_idx" ON "Product"("categoryId");
CREATE INDEX "Product_featured_idx" ON "Product"("featured");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE INDEX "ProductImage_sha256_idx" ON "ProductImage"("sha256");
