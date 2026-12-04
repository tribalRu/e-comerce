// Полоса брендов: нормализация на клиенте (types.ts), контракт brandBar
// в GET/PUT /api/settings, загрузка логотипов и фильтр ?line= в каталоге.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { stat } from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import sharp from "sharp";
import { db } from "@/lib/db";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { GET, PUT } from "@/app/api/settings/route";
import { GET as GET_PRODUCTS } from "@/app/api/products/route";
import { POST } from "@/app/api/upload/brand/route";
import { parseLineParam } from "@/app/page";
import {
  brandBarHref,
  DEFAULT_HERO_BANNERS,
  DEFAULT_SITE_FEATURES,
  normalizeBrandBar,
  type BrandBarItem,
} from "@/components/shop/types";

const item = (over: Partial<BrandBarItem>): BrandBarItem => ({
  id: "b1",
  name: "Модный показ",
  logo: "",
  link: { type: "line", line: "Модный показ" },
  hidden: false,
  ...over,
});

describe("normalizeBrandBar", () => {
  it("старый ответ без brandBar → пустой список", () => {
    expect(normalizeBrandBar(undefined)).toEqual([]);
    expect(
      normalizeBrandBar({
        features: DEFAULT_SITE_FEATURES,
        hero: { ...DEFAULT_HERO_BANNERS.items[0] },
        banners: DEFAULT_HERO_BANNERS,
      } as never),
    ).toEqual([]);
  });

  it("битые элементы отбрасываются, ссылка по умолчанию — фильтр по линейке", () => {
    const result = normalizeBrandBar({
      brandBar: {
        items: [
          item({}),
          item({ id: "", name: "" }), // брак: пустое имя
          item({ id: "b3", logo: "https://cdn/x.png" }), // брак: чужой хост
          item({ id: "b4", name: "Barbie", link: { type: "product", productId: 5 } as never }), // брак: тип не из списка
        ],
      },
    } as never);
    expect(result.map((entry) => entry.id)).toEqual(["b1", "b4"]);
    expect(result[1].link).toEqual({ type: "line", line: "Barbie" });
  });

  it("дубликаты id получают суффикс", () => {
    const result = normalizeBrandBar({ brandBar: { items: [item({}), item({})] } } as never);
    expect(result[1].id).toMatch(/^b1-2$/);
  });

  it("скрытие бренда сохраняется, отсутствие поля — видимый", () => {
    const result = normalizeBrandBar({
      brandBar: { items: [item({}), item({ id: "b2", name: "Barbie", hidden: true })] },
    } as never);
    expect(result[0].hidden).toBe(false);
    expect(result[1].hidden).toBe(true);
  });
});

describe("brandBarHref", () => {
  it("line/category/collection → виртуальные роуты с encodeURIComponent", () => {
    expect(brandBarHref(item({}))).toBe(`/?line=${encodeURIComponent("Модный показ")}`);
    expect(brandBarHref(item({ link: { type: "category", categorySlug: "dolls" } }))).toBe("/?category=dolls");
    expect(brandBarHref(item({ link: { type: "collection", collectionSlug: "barbie" } }))).toBe("/?collection=barbie");
  });
});

describe("parseLineParam", () => {
  it("useSearchParams уже декодирует: значение приходит как есть, включая %", () => {
    expect(parseLineParam("Модный показ")).toBe("Модный показ");
    expect(parseLineParam("Скидка 50%")).toBe("Скидка 50%");
  });

  it("мусор отбрасывается: пустое, слишком длинное", () => {
    expect(parseLineParam(null)).toBeNull();
    expect(parseLineParam("")).toBeNull();
    expect(parseLineParam("   ")).toBeNull();
    expect(parseLineParam("л".repeat(81))).toBeNull();
    expect(parseLineParam("л".repeat(80))).toBe("л".repeat(80));
  });
});

// ---------- Контракт brandBar в GET/PUT /api/settings ----------

const ADMIN = `${ADMIN_COOKIE}=${createAdminSessionToken()}`;
const HEADERS = { origin: "http://localhost:3000", host: "localhost:3000", cookie: ADMIN };

const putSettings = (body: unknown) =>
  PUT(
    new NextRequest("http://localhost:3000/api/settings", {
      method: "PUT",
      headers: HEADERS,
      body: JSON.stringify(body),
    }),
  );

const getSettings = () => GET();

async function ensureLine(value: string) {
  await db.specOption.upsert({
    where: {
      field_parentField_parentValue_value: {
        field: "productLine",
        parentField: "",
        parentValue: "",
        value,
      },
    },
    create: { field: "productLine", value, parentField: "", parentValue: "", sort: 0 },
    update: {},
  });
}

describe("PUT/GET /api/settings brandBar", () => {
  beforeEach(async () => {
    await putSettings({ brandBar: { items: [] } });
  });

  it("валидный список сохраняется и читается", async () => {
    await ensureLine("Модный показ");
    const put = await putSettings({
      brandBar: {
        items: [
          { id: "b1", name: "Модный показ", logo: "", hidden: true, link: { type: "line", line: "Модный показ" } },
        ],
      },
    });
    expect(put.status).toBe(200);
    const data = await getSettings().then((r) => r.json());
    expect(data.brandBar.items).toHaveLength(1);
    expect(data.brandBar.items[0].name).toBe("Модный показ");
    expect(data.brandBar.items[0].hidden).toBe(true);
  });

  it("без brandBar ответ содержит пустой список", async () => {
    const data = await getSettings().then((r) => r.json());
    expect(data.brandBar.items).toEqual([]);
  });

  it("несуществующее значение линейки → 400", async () => {
    const put = await putSettings({
      brandBar: { items: [{ id: "b1", name: "Нет такой", logo: "", link: { type: "line", line: "Нет такой" } }] },
    });
    expect(put.status).toBe(400);
  });

  it("чужой путь логотипа → 400", async () => {
    await ensureLine("Barbie");
    const put = await putSettings({
      brandBar: { items: [{ id: "b1", name: "Barbie", logo: "/images/hero/x.png", link: { type: "line", line: "Barbie" } }] },
    });
    expect(put.status).toBe(400);
  });

  it("категория-цель обязана существовать → 400", async () => {
    await ensureLine("Barbie");
    const put = await putSettings({
      brandBar: { items: [{ id: "b1", name: "Barbie", logo: "", link: { type: "category", categorySlug: "no-such" } }] },
    });
    expect(put.status).toBe(400);
  });

  it("больше 16 брендов → 400; дубль линейки → 400", async () => {
    await ensureLine("Barbie");
    const many = Array.from({ length: 17 }, (_, i) => ({
      id: `b${i}`,
      name: "Barbie",
      logo: "",
      link: { type: "line", line: "Barbie" },
    }));
    expect((await putSettings({ brandBar: { items: many } })).status).toBe(400);
    const dup = [
      { id: "b1", name: "Barbie", logo: "", link: { type: "line", line: "Barbie" } },
      { id: "b2", name: "Barbie", logo: "", link: { type: "line", line: "Barbie" } },
    ];
    expect((await putSettings({ brandBar: { items: dup } })).status).toBe(400);
  });
});

describe("POST /api/upload/brand", () => {
  const originalPublicDir = process.env.PUBLIC_DIR;
  const tempPublic = path.join(os.tmpdir(), `brand-bar-test-${process.pid}-${Date.now()}`);

  beforeEach(() => {
    process.env.PUBLIC_DIR = tempPublic;
  });

  afterEach(() => {
    if (originalPublicDir === undefined) delete process.env.PUBLIC_DIR;
    else process.env.PUBLIC_DIR = originalPublicDir;
  });

  it("загружает PNG в PUBLIC_DIR и возвращает путь /images/brands/…", async () => {
    const png = await sharp({
      create: { width: 8, height: 8, channels: 4, background: { r: 200, g: 0, b: 0, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const form = new FormData();
    form.set("file", new File([new Uint8Array(png)], "logo.png", { type: "image/png" }));
    const res = await POST(
      new NextRequest("http://localhost:3000/api/upload/brand", { method: "POST", headers: HEADERS, body: form }),
    );
    expect(res.status).toBe(201);
    const { url } = (await res.json()) as { url: string };
    expect(url).toMatch(/^\/images\/brands\/[0-9a-f-]+\.png$/);
    await expect(stat(path.join(tempPublic, url.slice(1)))).resolves.toBeTruthy();
  });

  it("не-картинка → 400", async () => {
    const form = new FormData();
    form.set("file", new File([new TextEncoder().encode("hello")], "x.txt", { type: "text/plain" }));
    const res = await POST(
      new NextRequest("http://localhost:3000/api/upload/brand", { method: "POST", headers: HEADERS, body: form }),
    );
    expect(res.status).toBe(400);
  });
});

describe("GET /api/products?line=", () => {
  it("фильтрует по specs.productLine без учёта регистра, черновики не показывает", async () => {
    const cat = await db.category.create({ data: { slug: "test-line-cat", name: "Тест" } });
    // published явно: дефолт схемы — draft, витрина черновики не показывает
    const base = { description: "d", price: 100, image: "/images/hero-dolls.png", categoryId: cat.id, status: "published" };
    await db.product.create({ data: { ...base, slug: "line-a", name: "A", specs: JSON.stringify({ productLine: "Модный показ" }) } });
    await db.product.create({ data: { ...base, slug: "line-b", name: "B", specs: JSON.stringify({ productLine: "Другая" }) } });
    await db.product.create({ data: { ...base, slug: "line-c", name: "C", status: "draft", specs: JSON.stringify({ productLine: "Модный показ" }) } });

    const res = await GET_PRODUCTS(
      new NextRequest("http://localhost:3000/api/products?line=" + encodeURIComponent("модный показ")),
    );
    const data = (await res.json()) as { slug: string }[];
    expect(data.map((p) => p.slug)).toEqual(["line-a"]);
  });

  it("без параметра — прежний полный список", async () => {
    const res = await GET_PRODUCTS(new NextRequest("http://localhost:3000/api/products"));
    const data = (await res.json()) as { slug: string }[];
    expect(data.some((p) => p.slug === "line-a")).toBe(true);
  });
});
