-- CreateTable
CREATE TABLE "SpecAlias" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "field" TEXT NOT NULL,
    "enValue" TEXT NOT NULL,
    "ruValue" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE INDEX "SpecAlias_field_idx" ON "SpecAlias"("field");

-- CreateIndex
CREATE UNIQUE INDEX "SpecAlias_field_enValue_key" ON "SpecAlias"("field", "enValue");
