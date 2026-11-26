-- CreateTable
CREATE TABLE "ImageCandidate" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "itemId" INTEGER NOT NULL,
    "productId" INTEGER,
    "pageUrl" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "previewPath" TEXT,
    "score" REAL NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "source" TEXT NOT NULL DEFAULT 'youloveit',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decidedAt" DATETIME,
    CONSTRAINT "ImageCandidate_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "ImportItem" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ImageCandidate_itemId_status_idx" ON "ImageCandidate"("itemId", "status");

-- CreateIndex
CREATE INDEX "ImageCandidate_productId_idx" ON "ImageCandidate"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "ImageCandidate_itemId_sourceUrl_key" ON "ImageCandidate"("itemId", "sourceUrl");
