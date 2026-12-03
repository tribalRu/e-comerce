// Полоса брендов: нормализация на клиенте (types.ts), контракт brandBar
// в GET/PUT /api/settings, загрузка логотипов и фильтр ?line= в каталоге.

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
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
