// Ленты коллекций на главной: контракт GET/PUT /api/settings collectionRibbons.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { db } from "@/lib/db";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { GET, PUT } from "@/app/api/settings/route";

const originalPublicDir = process.env.PUBLIC_DIR;
const tempPublic = path.join(os.tmpdir(), `ribbons-test-${process.pid}-${Date.now()}`);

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

beforeEach(async () => {
  process.env.PUBLIC_DIR = tempPublic;
  mkdirSync(path.join(tempPublic, "images", "hero"), { recursive: true });
  writeFileSync(path.join(tempPublic, "images", "hero", "ribbon-a.webp"), "x");
  writeFileSync(path.join(tempPublic, "images", "hero", "ribbon-b.webp"), "x");
  await db.collection.createMany({
    data: [
      { slug: "ribbon-test-a", name: "Лента А" },
      { slug: "ribbon-test-b", name: "Лента Б" },
    ],
  });
});

afterEach(async () => {
  if (originalPublicDir === undefined) delete process.env.PUBLIC_DIR;
  else process.env.PUBLIC_DIR = originalPublicDir;
  rmSync(tempPublic, { recursive: true, force: true });
  await db.collection.deleteMany({ where: { slug: { startsWith: "ribbon-test-" } } });
});

describe("collectionRibbons", () => {
  it("PUT сохраняет ленты, GET возвращает их в том же порядке", async () => {
    const put = await putSettings({
      collectionRibbons: {
        items: [
          { collectionSlug: "ribbon-test-b", image: "/images/hero/ribbon-b.webp", hidden: false },
          { collectionSlug: "ribbon-test-a", image: "/images/hero/ribbon-a.webp", hidden: true },
        ],
      },
    });
    expect(put.status).toBe(200);

    const get = await GET();
    const body = (await get.json()) as any;
    expect(body.collectionRibbons.items.map((item: any) => item.collectionSlug)).toEqual([
      "ribbon-test-b",
      "ribbon-test-a",
    ]);
    expect(body.collectionRibbons.items[1].hidden).toBe(true);
  });

  it("несуществующая коллекция → 400", async () => {
    const response = await putSettings({
      collectionRibbons: {
        items: [{ collectionSlug: "no-such-collection", image: "/images/hero/ribbon-a.webp" }],
      },
    });
    expect(response.status).toBe(400);
  });

  it("картинка вне /images/hero/ → 400", async () => {
    const response = await putSettings({
      collectionRibbons: {
        items: [{ collectionSlug: "ribbon-test-a", image: "/images/uploads/x.webp" }],
      },
    });
    expect(response.status).toBe(400);
  });

  it("пустой список очищает ленты", async () => {
    const response = await putSettings({ collectionRibbons: { items: [] } });
    expect(response.status).toBe(200);
    expect(response.body.collectionRibbons.items).toEqual([]);
  });
});
