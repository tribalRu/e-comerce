import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createDraftProduct } from "./helpers/db-helpers";

/**
 * Схема вариантов источников товара: строка на ссылку (amazon / youloveit /
 * mattel / toybytoy / перевод). Вариант перевода один на товар — поэтому
 * url = "" (NOT NULL: в SQLite NULL'ы в уникальном индексе считаются разными).
 */
describe("ProductSource — схема вариантов источников", () => {
  it("вариант translation — одна строка на товар", async () => {
    const id = await createDraftProduct({ sourceUrl: "https://www.amazon.com/dp/B0TBT1" });
    await db.productSource.create({ data: { productId: id, source: "translation", url: "" } });

    await expect(
      db.productSource.create({ data: { productId: id, source: "translation", url: "" } }),
    ).rejects.toThrow();
  });
});
