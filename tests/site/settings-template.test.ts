// Шаблон главной: контракт GET/PUT /api/settings homeTemplate.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { db } from "@/lib/db";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { GET, PUT } from "@/app/api/settings/route";

const originalPublicDir = process.env.PUBLIC_DIR;
const tempPublic = path.join(os.tmpdir(), `template-test-${process.pid}-${Date.now()}`);

const ADMIN_HEADERS: Record<string, string> = {
  origin: "http://localhost:3000",
  host: "localhost:3000",
  cookie: `${ADMIN_COOKIE}=${createAdminSessionToken()}`,
  "content-type": "application/json",
};

async function putSettings(body: Record<string, unknown>) {
  const request = new NextRequest("http://localhost:3000/api/settings", {
    method: "PUT",
    headers: ADMIN_HEADERS,
    body: JSON.stringify(body),
  });
  const response = await PUT(request);
  return { status: response.status, body: (await response.json()) as any };
}

async function saveRibbons() {
  const response = await putSettings({
    collectionRibbons: {
      items: [
        { collectionSlug: "template-test-a", image: "/images/hero/ribbon.webp" },
        { collectionSlug: "template-test-b", image: "/images/hero/ribbon.webp" },
      ],
    },
  });
  expect(response.status).toBe(200);
}

beforeEach(async () => {
  process.env.PUBLIC_DIR = tempPublic;
  mkdirSync(path.join(tempPublic, "images", "hero"), { recursive: true });
  writeFileSync(path.join(tempPublic, "images", "hero", "ribbon.webp"), "x");
  await db.collection.createMany({
    data: [
      { slug: "template-test-a", name: "Шаблон А" },
      { slug: "template-test-b", name: "Шаблон Б" },
    ],
  });
  await saveRibbons();
});

afterEach(async () => {
  if (originalPublicDir === undefined) delete process.env.PUBLIC_DIR;
  else process.env.PUBLIC_DIR = originalPublicDir;
  rmSync(tempPublic, { recursive: true, force: true });
  await db.collection.deleteMany({ where: { slug: { startsWith: "template-test-" } } });
});

describe("homeTemplate", () => {
  it("PUT сохраняет порядок и повторы, GET возвращает то же", async () => {
    const items = [
      { type: "categories" },
      { type: "ribbon", collectionSlug: "template-test-b" },
      { type: "hits" },
      { type: "ribbon", collectionSlug: "template-test-a" },
      { type: "hits" },
    ];
    const put = await putSettings({ homeTemplate: { items } });
    expect(put.status).toBe(200);

    const get = await GET();
    const body = (await get.json()) as any;
    expect(body.homeTemplate.items.map((item: any) => item.type)).toEqual([
      "categories",
      "ribbon",
      "hits",
      "ribbon",
      "hits",
    ]);
    expect(body.homeTemplate.items[1].collectionSlug).toBe("template-test-b");
  });

  it("неизвестный тип блока → 400", async () => {
    const response = await putSettings({ homeTemplate: { items: [{ type: "hack" }] } });
    expect(response.status).toBe(400);
  });

  it("лента без коллекции → 400", async () => {
    const response = await putSettings({ homeTemplate: { items: [{ type: "ribbon" }] } });
    expect(response.status).toBe(400);
  });

  it("лента с коллекцией без настроенной ленты → 400", async () => {
    const response = await putSettings({
      homeTemplate: { items: [{ type: "ribbon", collectionSlug: "no-such-ribbon" }] },
    });
    expect(response.status).toBe(400);
  });

  it("больше 30 блоков → 400", async () => {
    const items = Array.from({ length: 31 }, () => ({ type: "categories" }));
    const response = await putSettings({ homeTemplate: { items } });
    expect(response.status).toBe(400);
  });
});
