import { PrismaClient } from "../generated/prisma";

/**
 * Prisma Client сервиса закупок: своя схема и своя SQLite (purchasing.db).
 * Singleton защищает от лишних пулов при горячей перезагрузке Next.js.
 */
const globalForPrisma = globalThis as unknown as {
  purchasingPrisma?: PrismaClient;
};

export const db =
  globalForPrisma.purchasingPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.purchasingPrisma = db;
}
