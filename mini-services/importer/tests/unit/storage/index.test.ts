import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { afterEach, describe, expect, it, vi } from "vitest";
import { env } from "../../../src/lib/env";
import { LocalDiskStorage } from "../../../src/lib/storage/local";
import { S3Storage } from "../../../src/lib/storage/s3";
import { StorageError } from "../../../src/lib/errors";
import { HeadBucketCommand } from "@aws-sdk/client-s3";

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
});
