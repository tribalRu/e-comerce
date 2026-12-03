// Полоса брендов: нормализация на клиенте (types.ts), контракт brandBar
// в GET/PUT /api/settings, загрузка логотипов и фильтр ?line= в каталоге.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/lib/db";
import { createAdminSessionToken, ADMIN_COOKIE } from "@/lib/admin-auth";
import { GET, PUT } from "@/app/api/settings/route";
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
});

describe("brandBarHref", () => {
  it("line/category/collection → виртуальные роуты с encodeURIComponent", () => {
    expect(brandBarHref(item({}))).toBe(`/?line=${encodeURIComponent("Модный показ")}`);
    expect(brandBarHref(item({ link: { type: "category", categorySlug: "dolls" } }))).toBe("/?category=dolls");
    expect(brandBarHref(item({ link: { type: "collection", collectionSlug: "barbie" } }))).toBe("/?collection=barbie");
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
      brandBar: { items: [{ id: "b1", name: "Модный показ", logo: "", link: { type: "line", line: "Модный показ" } }] },
    });
    expect(put.status).toBe(200);
    const data = await getSettings().then((r) => r.json());
    expect(data.brandBar.items).toHaveLength(1);
    expect(data.brandBar.items[0].name).toBe("Модный показ");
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
