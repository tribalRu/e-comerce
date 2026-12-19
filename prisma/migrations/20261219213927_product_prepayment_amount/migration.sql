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
    "hoverImage" TEXT NOT NULL DEFAULT '',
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
    "brandOriginal" TEXT,
    "lineOriginal" TEXT,
    "characterOriginal" TEXT,
    "shipperAvailable" BOOLEAN NOT NULL DEFAULT false,
    "prepaymentAmount" INTEGER NOT NULL DEFAULT 0,
    "orderable" BOOLEAN NOT NULL DEFAULT false,
    "newUntil" DATETIME,
    "clearance" BOOLEAN NOT NULL DEFAULT false,
    "sourceName" TEXT,
    "sourceDescription" TEXT,
    "translatedAt" DATETIME,
    "searchTerms" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "Product_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Product" ("ageMin", "badge", "brand", "brandOriginal", "categoryId", "characterOriginal", "clearance", "createdAt", "description", "featured", "hoverImage", "id", "image", "lastScrapedAt", "lineOriginal", "name", "newUntil", "oldPrice", "orderable", "originalCurrency", "originalPrice", "price", "rating", "reviewsCount", "searchTerms", "shipperAvailable", "slug", "sourceCodes", "sourceDescription", "sourceName", "sourceSite", "sourceUrl", "specs", "status", "stock", "translatedAt", "updatedAt") SELECT "ageMin", "badge", "brand", "brandOriginal", "categoryId", "characterOriginal", "clearance", "createdAt", "description", "featured", "hoverImage", "id", "image", "lastScrapedAt", "lineOriginal", "name", "newUntil", "oldPrice", "orderable", "originalCurrency", "originalPrice", "price", "rating", "reviewsCount", "searchTerms", "shipperAvailable", "slug", "sourceCodes", "sourceDescription", "sourceName", "sourceSite", "sourceUrl", "specs", "status", "stock", "translatedAt", "updatedAt" FROM "Product";
DROP TABLE "Product";
ALTER TABLE "new_Product" RENAME TO "Product";
CREATE UNIQUE INDEX "Product_slug_key" ON "Product"("slug");
CREATE UNIQUE INDEX "Product_sourceUrl_key" ON "Product"("sourceUrl");
CREATE INDEX "Product_categoryId_idx" ON "Product"("categoryId");
CREATE INDEX "Product_featured_idx" ON "Product"("featured");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
