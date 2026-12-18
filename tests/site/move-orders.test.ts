import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { ensureImportedCategory } from "./helpers/db-helpers";

// Скрипт переноса — CLI для bun (bun:sqlite под раннером Vitest не резолвится),
// поэтому тест запускает его процессом и проверяет вывод: скрипт сам
// перечитывает целевую БД после записи (read-back).

const ORDERS_ROOT = path.resolve("mini-services/orders");

/** Временная orders-БД с настоящими миграциями сервиса. */
function tempOrdersDb(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "move-orders-"));
  const file = path.join(dir, "orders.db");
  const migrate = spawnSync(
    process.execPath,
    [
      path.resolve("node_modules/prisma/build/index.js"),
      "migrate",
      "deploy",
      "--schema=prisma/schema.prisma",
    ],
    {
      cwd: ORDERS_ROOT,
      env: { ...process.env, ORDERS_DATABASE_URL: `file:${file}` },
      stdio: "pipe",
    },
  );
  if (migrate.status !== 0) {
    throw new Error(`migrate deploy orders failed: ${String(migrate.stderr)}`);
  }
  return file;
}

function runScript(ordersFile: string, args: string[] = []): { status: number | null; stdout: string } {
  const env = {
    ...process.env,
    // Сайт - временная тестовая БД из tests/setup.ts
    DATABASE_URL: process.env.DATABASE_URL,
    ORDERS_DATABASE_URL: `file:${ordersFile}`,
  };
  // На Windows bun из npm - это shim (bun.cmd), его запускает только shell
  const result =
    process.platform === "win32"
      ? spawnSync(`bun scripts/move-orders.ts ${args.join(" ")}`, {
          shell: true,
          env,
          encoding: "utf8",
        })
      : spawnSync("bun", ["scripts/move-orders.ts", ...args], { env, encoding: "utf8" });
  return { status: result.status, stdout: result.stdout ?? "" };
}

describe("scripts/move-orders", () => {
  it("dry-run не пишет, перенос идёт один раз, счётчик = максимум номера", async () => {
    const { id: categoryId } = await ensureImportedCategory();
    const product = await db.product.create({
      data: {
        slug: `move-orders-${Math.floor(Math.random() * 1e9)}`,
        name: "Товар переноса",
        description: "",
        price: 100,
        image: "",
        categoryId,
      },
    });
    await db.order.create({
      data: {
        number: "КМ-777001",
        cartId: "move-orders",
        customerName: "Перенос",
        phone: "1",
        total: 100,
        items: {
          create: { productId: product.id, name: "Кукла", price: 100, image: "", quantity: 1 },
        },
      },
    });
    const ordersFile = tempOrdersDb();

    const dry = runScript(ordersFile, ["--dry-run"]);
    expect(dry.status).toBe(0);
    // Целевая БД пуста и dry-run ничего не записал
    expect(dry.stdout).toContain("orders: заказов 0, позиций 0, счётчик 0");

    const first = runScript(ordersFile);
    expect(first.status).toBe(0);
    expect(first.stdout).toContain("orders после: заказов 1, позиций 1, счётчик 777001");

    // Повторный запуск не дублирует
    const second = runScript(ordersFile);
    expect(second.status).toBe(0);
    expect(second.stdout).toContain("orders после: заказов 1, позиций 1, счётчик 777001");
  });
});
