// Тип ссылки баннера в редакторе не «схлопывается» в none, пока цель не выбрана.

import { describe, expect, it } from "vitest";
import { normalizeBannerLink, rawBannerLinkType } from "@/components/shop/types";

describe("rawBannerLinkType", () => {
  it("незаполненная цель сохраняет выбранный тип (в отличие от нормализации)", () => {
    expect(normalizeBannerLink({ type: "product" })).toEqual({ type: "none" });
    expect(rawBannerLinkType({ type: "product" })).toBe("product");
  });

  it("заполненная цель и все типы читаются как есть", () => {
    expect(rawBannerLinkType({ type: "product", productId: 5 })).toBe("product");
    expect(rawBannerLinkType({ type: "category", categorySlug: "dolls" })).toBe("category");
    expect(rawBannerLinkType({ type: "collection", collectionSlug: "best" })).toBe("collection");
    expect(rawBannerLinkType({ type: "none" })).toBe("none");
  });

  it("битые значения → none", () => {
    expect(rawBannerLinkType({ type: "hack" })).toBe("none");
    expect(rawBannerLinkType(null)).toBe("none");
    expect(rawBannerLinkType("product")).toBe("none");
  });
});
