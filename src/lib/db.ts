import { PrismaClient } from "@prisma/client";
import { applySqlitePragmas } from "./sqlite-pragmas";

/**
 * Prisma Client сайта (каталог, корзина, заказы, настройки).
 *
 * Singleton через globalThis: hot reload в dev не плодит подключения.
 * Каталог принадлежит сайту; importer пишет в него только через
 * подписанный внутренний API /api/internal/catalog/*.
 */
const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ['query'],
  });

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db;

// WAL — свойство файла БД, достаточно включить один раз при инициализации.
void applySqlitePragmas(db);
