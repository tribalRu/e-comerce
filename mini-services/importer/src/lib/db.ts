import { PrismaClient } from "../generated/prisma";
import { env } from "./env";
import { applySqlitePragmas } from "./sqlite-pragmas";

/**
 * Prisma Client для модуля импорта.
 *
 * Клиент генерируется из собственной схемы mini-services/importer/prisma и
 * работает с отдельной SQLite-базой importer.db. Каталог сайта в этой БД
 * отсутствует: запись в него идёт только через внутренний HTTP API сайта.
 * Singleton защищает от лишних пулов при горячей перезагрузке Next.js.
 */
const globalForPrisma = globalThis as unknown as {
  importerPrisma?: PrismaClient;
};

export const db =
  globalForPrisma.importerPrisma ??
  new PrismaClient({
    log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (env.NODE_ENV !== "production") {
  globalForPrisma.importerPrisma = db;
}

// WAL — свойство файла БД importer, достаточно включить один раз.
void applySqlitePragmas(db);
