// Расширенные фильтры каталога: цена, наличие, «под заказ».

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { GET } from "@/app/api/products/route";

let categoryId: number;
const ids: number[] = [];

async function getProducts(query: string): Promise<{ id: number }[]> {
  const response = await GET(
    new NextRequest(`http://localhost:3000/api/products?${query}`),
  );
  expect(response.status).toBe(200);
  return (await response.json()) as { id: number }[];
}

beforeAll(async () => {
  const category = await db.category.create({
    data: { slug: `filters-cat-${Math.floor(Math.random() * 1e9)}`, name: "Фильтры" },
  });
  categoryId = category.id;
  const base = {
    description: "",
    image: "",
    status: "published",
    categoryId,
  };
  const rows = await Promise.all([
    db.product.create({ data: { ...base, slug: `f-cheap-${Date.now()}`, name: "Дешёвая", price: 500, stock: 2 } }),
    db.product.create({ data: { ...base, slug: `f-expensive-${Date.now()}`, name: "Дорогая под заказ", price: 5000, stock: 0, orderable: true } }),
    db.product.create({ data: { ...base, slug: `f-soldout-${Date.now()}`, name: "Распродана", price: 5000, stock: 0 } }),
  ]);
  ids.push(...rows.map((row) => row.id));
});

afterAll(async () => {
  await db.product.deleteMany({ where: { id: { in: ids } } });
  await db.category.delete({ where: { id: categoryId } });
});

describe("GET /api/products — расширенные фильтры", () => {
  it("priceMin/priceMax ограничивают цену", async () => {
    const cheap = await getProducts(`priceMax=1000&search=Дешёвая`);
    expect(cheap.map((product) => product.id)).toContain(ids[0]);
    expect(cheap.map((product) => product.id)).not.toContain(ids[1]);
  });

  it("available=1 скрывает нулевой остаток", async () => {
    const available = await getProducts("available=1&search=Дорогая под заказ");
    expect(available).toHaveLength(0);
  });

  it("orderable=1 показывает товар под заказ при нулевом остатке", async () => {
    const orderable = await getProducts("orderable=1&search=под заказ");
    expect(orderable.map((product) => product.id)).toEqual([ids[1]]);
  });

  it("ids=... возвращает только выбранные товары", async () => {
    const selected = await getProducts(`ids=${ids[0]},${ids[2]}`);
    expect(selected.map((product) => product.id).sort((a, b) => a - b)).toEqual(
      [ids[0], ids[2]].sort((a, b) => a - b),
    );
  });

  it("ids без валидных значений даёт пусто, а не весь каталог", async () => {
    expect(await getProducts("ids=abc")).toHaveLength(0);
  });
});
