-- CreateTable
CREATE TABLE "OzonPoint" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "technicalName" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT '',
    "region" TEXT NOT NULL DEFAULT '',
    "city" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL,
    "hours" TEXT NOT NULL DEFAULT '',
    "lat" REAL,
    "lon" REAL,
    "geocodeFailed" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" DATETIME NOT NULL
);

-- CreateIndex
CREATE UNIQUE INDEX "OzonPoint_technicalName_key" ON "OzonPoint"("technicalName");

-- CreateIndex
CREATE INDEX "OzonPoint_city_idx" ON "OzonPoint"("city");
