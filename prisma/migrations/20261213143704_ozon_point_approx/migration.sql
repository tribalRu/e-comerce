-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_OzonPoint" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT,
    "technicalName" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT '',
    "region" TEXT NOT NULL DEFAULT '',
    "city" TEXT NOT NULL DEFAULT '',
    "address" TEXT NOT NULL,
    "hours" TEXT NOT NULL DEFAULT '',
    "lat" REAL,
    "lon" REAL,
    "approx" BOOLEAN NOT NULL DEFAULT false,
    "geocodeFailed" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_OzonPoint" ("address", "city", "geocodeFailed", "hours", "id", "lat", "lon", "region", "technicalName", "type", "updatedAt") SELECT "address", "city", "geocodeFailed", "hours", "id", "lat", "lon", "region", "technicalName", "type", "updatedAt" FROM "OzonPoint";
DROP TABLE "OzonPoint";
ALTER TABLE "new_OzonPoint" RENAME TO "OzonPoint";
CREATE UNIQUE INDEX "OzonPoint_technicalName_key" ON "OzonPoint"("technicalName");
CREATE INDEX "OzonPoint_city_idx" ON "OzonPoint"("city");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
