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
    for (const query of ["барби", "модн", "fashion", "барбй", "baribe", "jjx97", "dl023a", "barbi"]) {
      expect(await searchIds(query)).toContain(productId);
    }
  });

  it("не находит посторонний запрос", async () => {
    expect(await searchIds("трансформер")).not.toContain(productId);
  });
});
