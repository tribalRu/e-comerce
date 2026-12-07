// Картинка и показ на главной у категории: контракт /api/categories.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { db } from "@/lib/db";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { GET } from "@/app/api/categories/route";
import { PUT } from "@/app/api/categories/[id]/route";

const originalPublicDir = process.env.PUBLIC_DIR;
const tempPublic = path.join(os.tmpdir(), `categories-fields-${process.pid}-${Date.now()}`);

const ADMIN_HEADERS: Record<string, string> = {
  origin: "http://localhost:3000",
  host: "localhost:3000",
  cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}`,
  "content-type": "application/json",
};

let categoryId: number;

async function putCategory(id: number, body: Record<string, unknown>) {
  const request = new NextRequest(`http://localhost:3000/api/categories/${id}`, {
    method: "PUT",
    headers: ADMIN_HEADERS,
    body: JSON.stringify(body),
  });
  const response = await PUT(request, { params: Promise.resolve({ id: String(id) }) });
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}

beforeEach(async () => {
  process.env.PUBLIC_DIR = tempPublic;
  mkdirSync(path.join(tempPublic, "images", "uploads"), { recursive: true });
  writeFileSync(path.join(tempPublic, "images", "uploads", "cat-photo.webp"), "x");
  const created = await db.category.create({
    data: { slug: `fields-test-${Math.floor(Math.random() * 1e9)}`, name: "Тестовая категория" },
  });
  categoryId = created.id;
});

afterEach(async () => {
  if (originalPublicDir === undefined) delete process.env.PUBLIC_DIR;
  else process.env.PUBLIC_DIR = originalPublicDir;
  rmSync(tempPublic, { recursive: true, force: true });
  await db.category.deleteMany({ where: { id: categoryId } });
});

describe("PUT /api/categories/[id] — картинка и показ на главной", () => {
  it("сохраняет картинку из uploads и showOnHome=false, GET их возвращает", async () => {
    const response = await putCategory(categoryId, {
      image: "/images/uploads/cat-photo.webp",
      showOnHome: false,
    });
    expect(response.status).toBe(200);
    expect(response.body.image).toBe("/images/uploads/cat-photo.webp");
    expect(response.body.showOnHome).toBe(false);

    const get = await GET(new NextRequest("http://localhost:3000/api/categories"));
    const list = (await get.json()) as { id: number; image: string; showOnHome: boolean }[];
    const row = list.find((item) => item.id === categoryId);
    expect(row?.image).toBe("/images/uploads/cat-photo.webp");
    expect(row?.showOnHome).toBe(false);
  });

  it("пустая строка очищает картинку (заглушка на витрине)", async () => {
    const response = await putCategory(categoryId, { image: "" });
    expect(response.status).toBe(200);
    expect(response.body.image).toBe("");
  });

  it("несуществующий файл картинки → 400", async () => {
    const response = await putCategory(categoryId, { image: "/images/uploads/nope.webp" });
    expect(response.status).toBe(400);
  });

  it("чужой каталог картинки → 400", async () => {
    const response = await putCategory(categoryId, { image: "/images/products/x.png" });
    expect(response.status).toBe(400);
  });

  it("showOnHome не boolean → 400", async () => {
    const response = await putCategory(categoryId, { showOnHome: "yes" });
    expect(response.status).toBe(400);
  });
});
