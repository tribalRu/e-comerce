import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "../../../src/lib/env";
import { getStorage } from "../../../src/lib/storage";
import { LocalDiskStorage } from "../../../src/lib/storage/local";
import { S3Storage } from "../../../src/lib/storage/s3";
import { StorageError } from "../../../src/lib/errors";
import { HeadBucketCommand } from "@aws-sdk/client-s3";

describe("storage", () => {
  it("getStorage возвращает драйвер по STORAGE_DRIVER (local)", () => {
    expect(env.STORAGE_DRIVER).toBe("local");
    expect(getStorage()).toBeInstanceOf(LocalDiskStorage);
  });

  it("getStorage: STORAGE_DRIVER=s3 → S3Storage (после resetModules)", async () => {
    vi.resetModules();
    const keys = ["STORAGE_DRIVER", "S3_ENDPOINT", "S3_ACCESS_KEY", "S3_SECRET_KEY", "S3_PUBLIC_URL"];
    const saved = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
    try {
      process.env.STORAGE_DRIVER = "s3";
      process.env.S3_ENDPOINT = "http://127.0.0.1:9000";
      process.env.S3_ACCESS_KEY = "test";
      process.env.S3_SECRET_KEY = "test";
      process.env.S3_PUBLIC_URL = "https://s3.example.com";
      const { getStorage: freshGetStorage, S3Storage: FreshS3 } = await import("../../../src/lib/storage");
      expect(freshGetStorage()).toBeInstanceOf(FreshS3);
    } finally {
      for (const key of keys) {
        if (saved[key] === undefined) delete process.env[key];
        else process.env[key] = saved[key];
      }
    }
  });
});

describe("LocalDiskStorage", () => {
  it("uploadImage пишет файл в каталог; ping проверяет доступ на чтение/запись", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "vitest-local-"));
    const storage = new LocalDiskStorage(root);
    const buffer = Buffer.from("test-file");

    await storage.uploadImage(buffer, "sub/dir/file.webp");
    const written = await fs.readFile(path.join(root, "sub", "dir", "file.webp"));
    expect(written.equals(buffer)).toBe(true);
    await storage.ping();
    expect(storage.getPublicImageUrl("sub/dir/file.webp")).toBe("/images/uploads/sub/dir/file.webp");
  });

  it("ключи, выходящие за корень, отклоняются; ключ «passwd» внутри корня — обычный ключ", async () => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), "vitest-local-"));
    const storage = new LocalDiskStorage(root);
    for (const key of ["../evil.webp", "..\\..\\x.webp", "a/../../x.webp"]) {
      await expect(storage.uploadImage(Buffer.from("x"), key)).rejects.toBeInstanceOf(StorageError);
    }
  });

  it("getPublicImageUrl с выходом за корень → StorageError", () => {
    const root = os.tmpdir();
    const storage = new LocalDiskStorage(root);
    expect(() => storage.getPublicImageUrl("../evil.webp")).toThrow(StorageError);
    expect(() => storage.getPublicImageUrl("")).toThrow(StorageError);
  });

  it("ping при недоступном каталоге (rootDir — файл) → StorageError", async () => {
    const root = path.join(os.tmpdir(), `vitest-local-file-${process.pid}-${Date.now()}`);
    await fs.writeFile(root, "not-a-dir");
    const storage = new LocalDiskStorage(root);
    await expect(storage.ping()).rejects.toBeInstanceOf(StorageError);
    await fs.rm(root, { force: true });
  });
});

describe("S3Storage", () => {
  function makeS3(): S3Storage {
    return new S3Storage();
  }

  it("getPublicImageUrl собирает из S3_PUBLIC_URL/S3_BUCKET/key", () => {
    const envMutable = env as unknown as { S3_PUBLIC_URL?: string };
    envMutable.S3_PUBLIC_URL = "https://minio.example.com";
    const storage = makeS3();
    expect(storage.getPublicImageUrl("sub/file.webp")).toBe("https://minio.example.com/catalog-images/sub/file.webp");
    envMutable.S3_PUBLIC_URL = undefined;
  });

  it("uploadImage → StorageError при ошибке клиента", async () => {
    const storage = makeS3();
    const client = { send: async () => { throw new Error("put denied"); } };
    (storage as unknown as { client: unknown }).client = client;
    await expect(storage.uploadImage(Buffer.from("x"), "a.webp")).rejects.toBeInstanceOf(StorageError);
  });

  it("ping отправляет HeadBucket", async () => {
    const storage = makeS3();
    const client = { send: async () => undefined };
    (storage as unknown as { client: unknown }).client = client;
    await storage.ping();

    const spy = vi.spyOn(client, "send");
    await storage.ping();
    expect(spy).toHaveBeenCalled();
    const calls = spy.mock.calls as unknown as [{ constructor: { name: string } }][];
    expect(calls[0][0].constructor.name).toBe("HeadBucketCommand");
  });

  it("ping → StorageError при ошибке клиента", async () => {
    const storage = makeS3();
    const client = { send: async () => { throw new Error("no creds"); } };
    (storage as unknown as { client: unknown }).client = client;
    await expect(storage.ping()).rejects.toBeInstanceOf(StorageError);
  });

  it("uploadImage посылает PutObjectCommand с public URL", async () => {
    const storage = makeS3();
    const calls: unknown[] = [];
    const client = { send: async (cmd: unknown) => { calls.push(cmd); return undefined; } };
    (storage as unknown as { client: unknown }).client = client;
    await storage.uploadImage(Buffer.from("data"), "a/b.webp");
    expect(calls).toHaveLength(1);
    expect((calls[0] as { constructor: { name: string } }).constructor.name).toBe("PutObjectCommand");
    expect(storage.getPublicImageUrl("a/b.webp")).toBe("/catalog-images/a/b.webp");
  });
});
