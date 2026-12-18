// Перенос заказов из БД сайта в БД orders-сервиса (фаза 1 выноса заказов).
//
// Запуск (сайт остановлен, иначе новые заказы потеряются между копией и переключением):
//
//   bun scripts/move-orders.ts [--dry-run]
//
// Переменные окружения:
//   DATABASE_URL        - БД сайта (откуда переносим Order/OrderItem);
//   ORDERS_DATABASE_URL - БД orders-сервиса (уже с применёнными миграциями).
//
// Относительные file: пути считаются от prisma/ (как у Prisma). Повторный
// запуск безопасен: заказы вставляются по id (INSERT OR IGNORE), а счётчик
// номера поднимается до максимума, но никогда не уменьшается.

import { Database } from "bun:sqlite";
import path from "node:path";

export interface DbState {
  orders: number;
  items: number;
  counter: number;
}

export interface MoveResult {
  site: { orders: number; items: number; counter: number };
  ordersDb: DbState;
}

function databaseFile(url: string | undefined, name: string): string {
  if (!url || !url.startsWith("file:")) {
    throw new Error(`${name} должен быть file:<путь к SQLite>`);
  }
  const raw = url.slice("file:".length).split("?")[0];
  return path.isAbsolute(raw) ? raw : path.resolve("prisma", raw);
}

/** Максимальный числовой суффикс номера вида КМ-<цифры>. */
export function maxNumber(numbers: string[]): number {
  let max = 0;
  for (const number of numbers) {
    const match = /^КМ-(\d+)$/u.exec(number.trim());
    if (match) max = Math.max(max, Number.parseInt(match[1], 10));
  }
  return max;
}

/** Текущее состояние целевой БД (заказы, позиции, значение счётчика). */
export function readOrdersState(orders: Database): DbState {
  const count = (table: string): number =>
    (orders.query(`SELECT COUNT(*) AS n FROM "${table}"`).get() as { n: number }).n;
  const counter = orders.query('SELECT "value" FROM "Counter" WHERE "name" = \'order\'').get() as
    | { value: number }
    | null;
  return { orders: count("Order"), items: count("OrderItem"), counter: counter?.value ?? 0 };
}

export function moveOrders(options: {
  siteUrl: string | undefined;
  ordersUrl: string | undefined;
  dryRun?: boolean;
}): MoveResult {
  const site = new Database(databaseFile(options.siteUrl, "DATABASE_URL"), { readonly: true });
  const orders = new Database(databaseFile(options.ordersUrl, "ORDERS_DATABASE_URL"));
  try {
    const orderRows = site.query('SELECT * FROM "Order"').all() as Record<string, unknown>[];
    const itemRows = site.query('SELECT * FROM "OrderItem"').all() as Record<string, unknown>[];
    const counter = maxNumber(orderRows.map((row) => String(row.number ?? "")));

    if (options.dryRun) {
      return {
        site: { orders: orderRows.length, items: itemRows.length, counter },
        ordersDb: readOrdersState(orders),
      };
    }

    orders.exec("BEGIN");
    try {
      const insertOrder = orders.prepare(
        `INSERT OR IGNORE INTO "Order"
          (id, userId, number, cartId, customerName, phone, email, address, pointId,
           delivery, payment, comment, total, status, idempotencyKey, createdAt)
         VALUES ($id, $userId, $number, $cartId, $customerName, $phone, $email, $address,
           $pointId, $delivery, $payment, $comment, $total, $status, NULL, $createdAt)`,
      );
      for (const row of orderRows) {
        insertOrder.run({
          $id: row.id as string,
          $userId: (row.userId as string | null) ?? null,
          $number: row.number as string,
          $cartId: row.cartId as string,
          $customerName: row.customerName as string,
          $phone: row.phone as string,
          $email: (row.email as string | null) ?? null,
          $address: (row.address as string | null) ?? null,
          $pointId: (row.pointId as string | null) ?? null,
          $delivery: row.delivery as string,
          $payment: row.payment as string,
          $comment: (row.comment as string | null) ?? null,
          $total: row.total as number,
          $status: row.status as string,
          $createdAt: row.createdAt as string,
        });
      }

      const insertItem = orders.prepare(
        `INSERT OR IGNORE INTO "OrderItem"
          (id, orderId, productId, name, price, image, quantity, withShipper, shipperFee)
         VALUES ($id, $orderId, $productId, $name, $price, $image, $quantity, $withShipper, $shipperFee)`,
      );
      for (const row of itemRows) {
        insertItem.run({
          $id: row.id as string,
          $orderId: row.orderId as string,
          $productId: row.productId as number,
          $name: row.name as string,
          $price: row.price as number,
          $image: row.image as string,
          $quantity: row.quantity as number,
          $withShipper: row.withShipper ? 1 : 0,
          $shipperFee: (row.shipperFee as number | null) ?? 0,
        });
      }

      orders
        .prepare(
          `INSERT INTO "Counter" ("name", "value") VALUES ('order', $value)
           ON CONFLICT("name") DO UPDATE SET "value" = MAX("value", excluded."value")`,
        )
        .run({ $value: counter });
      orders.exec("COMMIT");
    } catch (error) {
      orders.exec("ROLLBACK");
      throw error;
    }

    return {
      site: { orders: orderRows.length, items: itemRows.length, counter },
      ordersDb: readOrdersState(orders),
    };
  } finally {
    site.close();
    orders.close();
  }
}

// CLI: запускается только под bun (в тестах импортируется функция)
if (import.meta.main) {
  const dryRun = process.argv.includes("--dry-run");
  const result = moveOrders({
    siteUrl: process.env.DATABASE_URL,
    ordersUrl: process.env.ORDERS_DATABASE_URL,
    dryRun,
  });
  console.log(
    `сайт: заказов ${result.site.orders}, позиций ${result.site.items}, максимум номера ${result.site.counter}`,
  );
  if (dryRun) {
    console.log(
      `dry-run (ничего не записано); orders: заказов ${result.ordersDb.orders}, позиций ${result.ordersDb.items}, счётчик ${result.ordersDb.counter}`,
    );
  } else {
    console.log(
      `orders после: заказов ${result.ordersDb.orders}, позиций ${result.ordersDb.items}, счётчик ${result.ordersDb.counter}`,
    );
  }
}
