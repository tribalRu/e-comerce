import { describe, expect, it, vi } from "vitest";
import { env } from "../../src/lib/env";

describe("env", () => {
  it("по умолчанию (NODE_ENV=test) SCRAPER_MODE = stub", () => {
    expect(env.NODE_ENV).toBe("test");
    expect(env.SCRAPER_MODE).toBe("stub");
  });

  it("SCRAPER_MODE = real по умолчанию при NODE_ENV=production (без переменной)", async () => {
    vi.resetModules();
    const savedEnv = { ...process.env };
    const envMutable = process.env as { NODE_ENV?: string };
    envMutable.NODE_ENV = "production";
    delete process.env.SCRAPER_MODE;
    delete process.env.IMAGE_ALLOW_PRIVATE_HOSTS;
    try {
      const fresh = await import("../../src/lib/env");
      expect(fresh.env.NODE_ENV).toBe("production");
      expect(fresh.env.SCRAPER_MODE).toBe("real");
    } finally {
      vi.resetModules();
      Object.assign(process.env, savedEnv);
      envMutable.NODE_ENV = savedEnv.NODE_ENV;
      process.env.SCRAPER_MODE = "stub";
    }
  });

  it("STORAGE_DRIVER=s3 без S3_* → env throw с именем отсутствующего ключа", async () => {
    vi.resetModules();
    const savedEnv = { ...process.env };
    process.env.STORAGE_DRIVER = "s3";
    delete process.env.S3_ENDPOINT;
    try {
      await expect(import("../../src/lib/env")).rejects.toThrow(/S3_ENDPOINT/);
    } finally {
      vi.resetModules();
      Object.assign(process.env, savedEnv);
    }
  });

  it("IMAGE_ALLOW_PRIVATE_HOSTS=true + production → env throw", async () => {
    vi.resetModules();
    const savedEnv = { ...process.env };
    const envMutable = process.env as { NODE_ENV?: string; IMAGE_ALLOW_PRIVATE_HOSTS?: string };
    envMutable.NODE_ENV = "production";
    envMutable.IMAGE_ALLOW_PRIVATE_HOSTS = "true";
    try {
      await expect(import("../../src/lib/env")).rejects.toThrow(/IMAGE_ALLOW_PRIVATE_HOSTS/);
    } finally {
      vi.resetModules();
      Object.assign(process.env, savedEnv);
    }
  });

  it("пустая TRANSLATE_LOCAL_TIMEOUT_MS= — «не задано», старт не падает", async () => {
    vi.resetModules();
    const savedEnv = { ...process.env };
    process.env.TRANSLATE_LOCAL_TIMEOUT_MS = "";
    try {
      const fresh = await import("../../src/lib/env");
      expect(fresh.env.TRANSLATE_LOCAL_TIMEOUT_MS).toBeUndefined();
    } finally {
      vi.resetModules();
      Object.assign(process.env, savedEnv);
      if (savedEnv.TRANSLATE_LOCAL_TIMEOUT_MS === undefined) {
        delete process.env.TRANSLATE_LOCAL_TIMEOUT_MS;
      }
    }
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
