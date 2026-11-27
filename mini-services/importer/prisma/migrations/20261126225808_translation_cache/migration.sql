-- CreateTable
CREATE TABLE "Translation" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "hash" TEXT NOT NULL,
    "inputName" TEXT NOT NULL,
    "inputDescription" TEXT NOT NULL DEFAULT '',
    "inputSpecs" TEXT NOT NULL DEFAULT '',
    "output" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "templateVersion" INTEGER NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- CreateIndex
CREATE UNIQUE INDEX "Translation_hash_key" ON "Translation"("hash");
