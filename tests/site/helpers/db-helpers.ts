import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { db } from "@/lib/db";

/** Общие хелперы для контрактных тестов сайта: сущности во временной БД и тестовые файлы. */

export const testFilesCreated: string[] = [];

export async function ensureImportedCategory(): Promise<{ id: number }> {
  const existing = await db.category.findUnique({ where: { slug: "imported" } });
  if (existing) return { id: existing.id };
  const created = await db.category.create({
    data: { slug: "imported", name: "Импорт", sort: 0 },
  });
  return { id: created.id };
}

/** Черновик товара (статус draft, price 0) — сущность для позитивных и негативных тестов. */
export async function createDraftProduct(overrides: Record<string, unknown> = {}): Promise<number> {
  const { id } = await ensureImportedCategory();
  const product = await db.product.create({
    data: {
      slug: `test-${randomUUID().slice(0, 8)}`,
      name: "Черновик товара",
      description: "",
      price: 0,
      image: "",
      stock: 0,
      status: "draft",
      categoryId: id,
      ...overrides,
    },
    select: { id: true },
  });
  return product.id;
}

/** Тестовый файл фото в public/images/uploads (измеряемый под политику изоляции). */
export function createImageFile(name: string): string {
  const dir = path.join(process.cwd(), "public", "images", "uploads");
  fs.mkdirSync(dir, { recursive: true });
  const filePath = path.join(dir, name);
  fs.writeFileSync(filePath, "image-content");
  testFilesCreated.push(filePath);
  return `/images/uploads/${name}`;
}

export function cleanupTestFiles(): void {
  for (const filePath of testFilesCreated.splice(0)) {
    try {
      fs.rmSync(filePath, { force: true });
    } catch {
      // Уборка — не сбой тестов.
    }
  }
}
