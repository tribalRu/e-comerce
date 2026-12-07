-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_CartItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "cartId" TEXT NOT NULL,
    "productId" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL DEFAULT 1,
    "withShipper" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CartItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_CartItem" ("cartId", "createdAt", "id", "productId", "quantity") SELECT "cartId", "createdAt", "id", "productId", "quantity" FROM "CartItem";
DROP TABLE "CartItem";
ALTER TABLE "new_CartItem" RENAME TO "CartItem";
CREATE INDEX "CartItem_cartId_idx" ON "CartItem"("cartId");
CREATE UNIQUE INDEX "CartItem_cartId_productId_key" ON "CartItem"("cartId", "productId");
CREATE TABLE "new_OrderItem" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "orderId" TEXT NOT NULL,
    "productId" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "price" INTEGER NOT NULL,
    "image" TEXT NOT NULL,
    "quantity" INTEGER NOT NULL,
    "withShipper" BOOLEAN NOT NULL DEFAULT false,
    "shipperFee" INTEGER NOT NULL DEFAULT 0,
    CONSTRAINT "OrderItem_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "OrderItem_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_OrderItem" ("id", "image", "name", "orderId", "price", "productId", "quantity") SELECT "id", "image", "name", "orderId", "price", "productId", "quantity" FROM "OrderItem";
DROP TABLE "OrderItem";
ALTER TABLE "new_OrderItem" RENAME TO "OrderItem";
CREATE INDEX "OrderItem_orderId_idx" ON "OrderItem"("orderId");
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
    "sourceName" TEXT,
    "sourceDescription" TEXT,
    "translatedAt" DATETIME,
    "searchTerms" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "Product_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "Category" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "new_Product" ("ageMin", "badge", "brand", "brandOriginal", "categoryId", "createdAt", "description", "featured", "id", "image", "lastScrapedAt", "name", "oldPrice", "originalCurrency", "originalPrice", "price", "rating", "reviewsCount", "searchTerms", "slug", "sourceCodes", "sourceDescription", "sourceName", "sourceSite", "sourceUrl", "specs", "status", "stock", "translatedAt", "updatedAt") SELECT "ageMin", "badge", "brand", "brandOriginal", "categoryId", "createdAt", "description", "featured", "id", "image", "lastScrapedAt", "name", "oldPrice", "originalCurrency", "originalPrice", "price", "rating", "reviewsCount", "searchTerms", "slug", "sourceCodes", "sourceDescription", "sourceName", "sourceSite", "sourceUrl", "specs", "status", "stock", "translatedAt", "updatedAt" FROM "Product";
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
    "shipperSurcharge" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_SiteSettings" ("accountEnabled", "aiAssistantEnabled", "brandBar", "cartEnabled", "heroBanners", "heroCtaText", "heroImage", "heroInterval", "heroKicker", "heroSubtitle", "heroTitle", "heroVisible", "id", "updatedAt", "voiceSearchEnabled") SELECT "accountEnabled", "aiAssistantEnabled", "brandBar", "cartEnabled", "heroBanners", "heroCtaText", "heroImage", "heroInterval", "heroKicker", "heroSubtitle", "heroTitle", "heroVisible", "id", "updatedAt", "voiceSearchEnabled" FROM "SiteSettings";
DROP TABLE "SiteSettings";
ALTER TABLE "new_SiteSettings" RENAME TO "SiteSettings";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
