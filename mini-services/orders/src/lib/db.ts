import { PrismaClient } from "../generated/prisma";

/**
 * Prisma Client модуля заказов: своя схема и своя SQLite (orders.db).
 * Singleton защищает от лишних пулов при горячей перезагрузке Next.js.
 */
const globalForPrisma = globalThis as unknown as {
  ordersPrisma?: PrismaClient;
};

export const db =
  globalForPrisma.ordersPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.ordersPrisma = db;
}
