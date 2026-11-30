-- CreateTable
CREATE TABLE "ProductSource" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "productId" INTEGER NOT NULL,
    "source" TEXT NOT NULL,
    "url" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'pending',
    "error" TEXT,
    "name" TEXT,
    "description" TEXT,
    "photos" TEXT NOT NULL DEFAULT '[]',
    "fetchedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ProductSource_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ProductSource_productId_source_idx" ON "ProductSource"("productId", "source");

-- CreateIndex
CREATE UNIQUE INDEX "ProductSource_productId_source_url_key" ON "ProductSource"("productId", "source", "url");
