// Эффективный бейдж: «Новинка» действует, пока не истёк таймер.

import { describe, expect, it } from "vitest";
import { effectiveBadge } from "@/lib/product-badges";

const NOW = Date.parse("2026-12-08T12:00:00Z");
const days = (n: number) => new Date(NOW + n * 86_400_000).toISOString();

describe("effectiveBadge", () => {
  it("нови��ка активна до срока", () => {
    expect(effectiveBadge({ badge: "new", newUntil: days(5) }, NOW)).toBe("new");
  });

  it("после срока бейдж новинки исчезает", () => {
    expect(effectiveBadge({ badge: "new", newUntil: days(-1) }, NOW)).toBeNull();
  });

  it("старые записи без срока считаются новинкой", () => {
    expect(effectiveBadge({ badge: "new", newUntil: null }, NOW)).toBe("new");
  });

  it("другие бейджи не зависят от таймера", () => {
    expect(effectiveBadge({ badge: "hit", newUntil: days(-1) }, NOW)).toBe("hit");
    expect(effectiveBadge({ badge: null, newUntil: null }, NOW)).toBeNull();
  });
});
