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
    "brandOriginal" TEXT,
    "lineOriginal" TEXT,
    "characterOriginal" TEXT,
    "shipperAvailable" BOOLEAN NOT NULL DEFAULT false,
    "orderable" BOOLEAN NOT NULL DEFAULT false,
    "newUntil" DATETIME,
    "clearance" BOOLEAN NOT NULL DEFAULT false,
    "sourceName" TEXT,
    "sourceDescription" TEXT,
    "translatedAt" DATETIME,
    "searchTerms" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "Product_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Product" ("ageMin", "badge", "brand", "brandOriginal", "categoryId", "characterOriginal", "createdAt", "description", "featured", "id", "image", "lastScrapedAt", "lineOriginal", "name", "oldPrice", "orderable", "originalCurrency", "originalPrice", "price", "rating", "reviewsCount", "searchTerms", "shipperAvailable", "slug", "sourceCodes", "sourceDescription", "sourceName", "sourceSite", "sourceUrl", "specs", "status", "stock", "translatedAt", "updatedAt") SELECT "ageMin", "badge", "brand", "brandOriginal", "categoryId", "characterOriginal", "createdAt", "description", "featured", "id", "image", "lastScrapedAt", "lineOriginal", "name", "oldPrice", "orderable", "originalCurrency", "originalPrice", "price", "rating", "reviewsCount", "searchTerms", "shipperAvailable", "slug", "sourceCodes", "sourceDescription", "sourceName", "sourceSite", "sourceUrl", "specs", "status", "stock", "translatedAt", "updatedAt" FROM "Product";
DROP TABLE "Product";
ALTER TABLE "new_Product" RENAME TO "Product";
CREATE UNIQUE INDEX "Product_slug_key" ON "Product"("slug");
CREATE UNIQUE INDEX "Product_sourceUrl_key" ON "Product"("sourceUrl");
CREATE INDEX "Product_categoryId_idx" ON "Product"("categoryId");
CREATE INDEX "Product_featured_idx" ON "Product"("featured");
CREATE TABLE "new_SiteSettings" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT DEFAULT 1,
    "aiAssistantEnabled" BOOLEAN NOT NULL DEFAULT true,
    "voiceSearchEnabled" BOOLEAN NOT NULL DEFAULT true,
    "accountEnabled" BOOLEAN NOT NULL DEFAULT true,
    "cartEnabled" BOOLEAN NOT NULL DEFAULT true,
    "heroImage" TEXT NOT NULL DEFAULT '/images/hero-dolls.png',
    "heroKicker" TEXT NOT NULL DEFAULT 'Неделя кукол',
    "heroTitle" TEXT NOT NULL DEFAULT 'Мир кукол со скидками до 40%',
    "heroSubtitle" TEXT NOT NULL DEFAULT 'Модные наряды, уютные домики и фарфоровые коллекционные куклы — всё для игры и восхищения.',
    "heroCtaText" TEXT NOT NULL DEFAULT 'Смотреть каталог',
    "heroBanners" TEXT NOT NULL DEFAULT '[]',
    "heroVisible" INTEGER NOT NULL DEFAULT 1,
    "heroInterval" INTEGER NOT NULL DEFAULT 6,
    "brandBar" TEXT NOT NULL DEFAULT '[]',
    "collectionRibbons" TEXT NOT NULL DEFAULT '[]',
    "shipperSurcharge" INTEGER NOT NULL DEFAULT 0,
    "homeTemplate" TEXT NOT NULL DEFAULT '[]',
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_SiteSettings" ("accountEnabled", "aiAssistantEnabled", "brandBar", "cartEnabled", "collectionRibbons", "heroBanners", "heroCtaText", "heroImage", "heroInterval", "heroKicker", "heroSubtitle", "heroTitle", "heroVisible", "id", "shipperSurcharge", "updatedAt", "voiceSearchEnabled") SELECT "accountEnabled", "aiAssistantEnabled", "brandBar", "cartEnabled", "collectionRibbons", "heroBanners", "heroCtaText", "heroImage", "heroInterval", "heroKicker", "heroSubtitle", "heroTitle", "heroVisible", "id", "shipperSurcharge", "updatedAt", "voiceSearchEnabled" FROM "SiteSettings";
DROP TABLE "SiteSettings";
ALTER TABLE "new_SiteSettings" RENAME TO "SiteSettings";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
