import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { GET } from "@/app/api/products/route";

let categoryId: number;
let productId: number;

async function searchIds(query: string): Promise<number[]> {
  const response = await GET(
    new NextRequest(`http://localhost:3000/api/products?search=${encodeURIComponent(query)}`),
  );
  expect(response.status).toBe(200);
  return ((await response.json()) as { id: number }[]).map((product) => product.id);
}

beforeAll(async () => {
  const category = await db.category.create({
    data: { slug: `search-cat-${Math.floor(Math.random() * 1e9)}`, name: "Поиск" },
  });
  categoryId = category.id;
  const product = await db.product.create({
    data: {
      slug: `search-barbie-${Date.now()}`,
      name: "Кукла Барби Модница",
      description: "Кукла в розовом платье",
      image: "",
      price: 1000,
      status: "published",
      categoryId,
      brand: "Барби",
      brandOriginal: "Barbie",
      sourceName: "Barbie Fashion Doll",
      sourceCodes: JSON.stringify({ mattel: "JJX97", sku: "DL-023A" }),
      searchTerms: JSON.stringify(["кукла барби модница", "kukla barbi modnica"]),
    },
  });
  productId = product.id;
});

afterAll(async () => {
  await db.product.deleteMany({ where: { id: productId } });
  await db.category.delete({ where: { id: categoryId } });
});

describe("GET /api/products — поиск", () => {
  it("находит по RU/EN названию, части слова, опечатке и коду", async () => {
    for (const query of ["барби", "модн", "одница", "fashion", "барбй", "baribe", "jjx97", "dl023a", "barbi"]) {
      expect(await searchIds(query)).toContain(productId);
    }
  });

  it("не находит посторонний запрос", async () => {
    expect(await searchIds("трансформер")).not.toContain(productId);
    expect(await searchIds("!!!")).not.toContain(productId);
  });

  it("FTS-индекс синхронизируется триггерами create/update/delete", async () => {
    const created = await db.product.create({
      data: {
        slug: `search-fts-${Date.now()}`,
        name: "Проверка Индекса",
        description: "",
        image: "",
        price: 100,
        status: "published",
        categoryId,
      },
    });
    const ftsIds = async (token: string): Promise<number[]> => {
      const rows = await db.$queryRaw<{ id: number }[]>`
        SELECT "rowid" AS "id" FROM "ProductFts" WHERE "ProductFts" MATCH ${`${token}*`}
      `;
      return rows.map((row) => Number(row.id));
    };

    expect(await ftsIds("индекса")).toContain(created.id);
    await db.product.update({
      where: { id: created.id },
      data: { name: "Проверка Обновления" },
    });
    expect(await ftsIds("индекса")).not.toContain(created.id);
    expect(await ftsIds("обновления")).toContain(created.id);
    await db.product.delete({ where: { id: created.id } });
    expect(await ftsIds("обновления")).not.toContain(created.id);
  });
});
