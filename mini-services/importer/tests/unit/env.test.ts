import { describe, expect, it } from "vitest";
import { env } from "../../src/lib/env";

describe("env", () => {
  it("по умолчанию (NODE_ENV=test) SCRAPER_MODE = stub", () => {
    expect(env.NODE_ENV).toBe("test");
    expect(env.SCRAPER_MODE).toBe("stub");
  });

  it("остальные дефолты", () => {
    expect(env.STORAGE_DRIVER).toBe("local");
    expect(env.IMAGE_MAX_PER_ITEM).toBe(8);
    expect(env.IMAGE_ALLOW_PRIVATE_HOSTS).toBe(false);
    expect(env.REDIS_QUEUE_PREFIX).toMatch(/^catalog-test-\d+$/);
    expect(typeof env.INTERNAL_API_SECRET).toBe("string");
    expect(env.INTERNAL_API_SECRET.length).toBeGreaterThanOrEqual(32);
  });
});
