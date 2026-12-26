-- CreateTable
CREATE TABLE "SupportConversation" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT,
    "guestName" TEXT NOT NULL DEFAULT '',
    "contactEmail" TEXT NOT NULL DEFAULT '',
    "contactPhone" TEXT NOT NULL DEFAULT '',
    "accessTokenHash" TEXT,
    "orderId" TEXT,
    "orderNumber" TEXT,
    "status" TEXT NOT NULL DEFAULT 'open',
    "sourcePage" TEXT NOT NULL DEFAULT '',
    "adminUnread" INTEGER NOT NULL DEFAULT 0,
    "lastMessageAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "telegramChatId" TEXT,
    "telegramThreadId" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" DATETIME,
    CONSTRAINT "SupportConversation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "user" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "SupportMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "conversationId" TEXT NOT NULL,
    "author" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "adminLabel" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'site',
    "clientId" TEXT,
    "telegramMessageId" INTEGER,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "SupportMessage_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "SupportConversation" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_SiteSettings" (
    "id" INTEGER NOT NULL PRIMARY KEY AUTOINCREMENT DEFAULT 1,
    "aiAssistantEnabled" BOOLEAN NOT NULL DEFAULT true,
    "voiceSearchEnabled" BOOLEAN NOT NULL DEFAULT true,
    "accountEnabled" BOOLEAN NOT NULL DEFAULT true,
    "cartEnabled" BOOLEAN NOT NULL DEFAULT true,
    "deliveryProgressEnabled" BOOLEAN NOT NULL DEFAULT true,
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
    "productFormTemplates" TEXT NOT NULL DEFAULT '{}',
    "supportChatEnabled" BOOLEAN NOT NULL DEFAULT false,
    "supportSchedule" TEXT NOT NULL DEFAULT '{}',
    "updatedAt" DATETIME NOT NULL
);
INSERT INTO "new_SiteSettings" ("accountEnabled", "aiAssistantEnabled", "brandBar", "cartEnabled", "collectionRibbons", "deliveryProgressEnabled", "heroBanners", "heroCtaText", "heroImage", "heroInterval", "heroKicker", "heroSubtitle", "heroTitle", "heroVisible", "homeTemplate", "id", "productFormTemplates", "shipperSurcharge", "updatedAt", "voiceSearchEnabled") SELECT "accountEnabled", "aiAssistantEnabled", "brandBar", "cartEnabled", "collectionRibbons", "deliveryProgressEnabled", "heroBanners", "heroCtaText", "heroImage", "heroInterval", "heroKicker", "heroSubtitle", "heroTitle", "heroVisible", "homeTemplate", "id", "productFormTemplates", "shipperSurcharge", "updatedAt", "voiceSearchEnabled" FROM "SiteSettings";
DROP TABLE "SiteSettings";
ALTER TABLE "new_SiteSettings" RENAME TO "SiteSettings";
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;

-- CreateIndex
CREATE UNIQUE INDEX "SupportConversation_accessTokenHash_key" ON "SupportConversation"("accessTokenHash");

-- CreateIndex
CREATE INDEX "SupportConversation_userId_status_idx" ON "SupportConversation"("userId", "status");

-- CreateIndex
CREATE INDEX "SupportConversation_status_lastMessageAt_idx" ON "SupportConversation"("status", "lastMessageAt");

-- CreateIndex
CREATE UNIQUE INDEX "SupportConversation_telegramChatId_telegramThreadId_key" ON "SupportConversation"("telegramChatId", "telegramThreadId");

-- CreateIndex
CREATE UNIQUE INDEX "SupportMessage_telegramMessageId_key" ON "SupportMessage"("telegramMessageId");

-- CreateIndex
CREATE INDEX "SupportMessage_conversationId_createdAt_idx" ON "SupportMessage"("conversationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "SupportMessage_conversationId_clientId_key" ON "SupportMessage"("conversationId", "clientId");
