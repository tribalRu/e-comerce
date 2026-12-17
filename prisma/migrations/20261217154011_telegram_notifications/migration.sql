-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_user" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerified" BOOLEAN NOT NULL DEFAULT false,
    "image" TEXT,
    "phone" TEXT NOT NULL DEFAULT '',
    "birthday" TEXT NOT NULL DEFAULT '',
    "telegramChatId" TEXT,
    "telegramUsername" TEXT NOT NULL DEFAULT '',
    "telegramNotifications" BOOLEAN NOT NULL DEFAULT false,
    "telegramLinkToken" TEXT NOT NULL DEFAULT '',
    "telegramLinkExpiresAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_user" ("birthday", "createdAt", "email", "emailVerified", "id", "image", "name", "phone", "updatedAt") SELECT "birthday", "createdAt", "email", "emailVerified", "id", "image", "name", "phone", "updatedAt" FROM "user";
DROP TABLE "user";
ALTER TABLE "new_user" RENAME TO "user";
CREATE UNIQUE INDEX "user_telegramChatId_key" ON "user"("telegramChatId");
CREATE UNIQUE INDEX "user_email_key" ON "user"("email");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
