import { PrismaClient } from "@prisma/client";
import { env } from "./env";

/**
 * Prisma Client для модуля импорта.
 *
 * Клиент генерируется из корневой prisma/schema.prisma (общая схема и общая
 * SQLite-база сайта) и переиспользуется через workspace — своей схемы у importer
 * нет. Singleton защищает от лишних пулов при горячей перезагрузке Next.js.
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
