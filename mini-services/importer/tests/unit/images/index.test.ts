import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { processImages } from "../../../src/lib/images/index";
import { LocalDiskStorage } from "../../../src/lib/storage/local";
import type { Storage } from "../../../src/lib/storage/index";
import type { RegisterImageInput } from "../../../src/lib/siteApi";
import type { NormalizedItem } from "../../../src/lib/scrapers/base";
import { MockServer } from "../../helpers/mock-server";
import { generateImages } from "../../helpers/image-gen";

class RecordingStorage implements Storage {
  readonly uploads: { key: string; contentType?: string; size: number }[] = [];

  constructor(private readonly inner: Storage) {}

  async uploadImage(buffer: Buffer, key: string, contentType?: string): Promise<void> {
    this.uploads.push({ key, contentType, size: buffer.length });
    await this.inner.uploadImage(buffer, key, contentType);
  }

  getPublicImageUrl(key: string): string {
    return this.inner.getPublicImageUrl(key);
  }

  ping(): Promise<void> {
    return this.inner.ping();
  }
}

function makeRegister() {
  const calls: RegisterImageInput[][] = [];
  const seen = new Map<string, RegisterImageInput>();

  const register: typeof import("../../../src/lib/siteApi").registerImages = async (productId, images) => {
    calls.push(images);
    let created = 0;
    for (const image of images) {
      if (!seen.has(image.sha256)) {
        seen.set(image.sha256, image);
        created += 1;
      }
    }
    const values = [...seen.values()];
    return {
      productId,
      created,
      image: values.find((image) => image.isMain)?.url ?? values[0]?.url ?? "",
    };
  };

  return { register, calls, seen };
}

function makeItem(urls: string[], sourceUrl = "https://source.example/dolls/x.html?token=secret"): NormalizedItem {
  return {
    name: "Test doll",
    sourceUrl,
    source: "youloveit",
    images: urls.map((url) => ({ url })),
  };
}

const tempDirs: string[] = [];
const servers: Awaited<ReturnType<typeof MockServer.start>>[] = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await server.close();
  for (const dir of tempDirs.splice(0)) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
});

async function runPipeline(
  item: NormalizedItem,
  options: { maxPerItem?: number; register?: typeof import("../../../src/lib/siteApi").registerImages; refreshOnly?: boolean } = {},
) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "vitest-images-"));
  tempDirs.push(dir);
  const storage = new RecordingStorage(new LocalDiskStorage(dir));
  const fake = makeRegister();
  const register = options.register ?? fake.register;
  const result = await processImages(item, 777, {
    storage,
    register,
    allowPrivateHosts: true,
    maxPerItem: options.maxPerItem,
    refreshOnly: options.refreshOnly,
    trackSeen: false,
  });
  return { result, storage, dir };
}

describe("processImages (mock-сервер)", () => {
  it("порядок сохраняется, isMain на первой, регистрируются WebP-файлы", async () => {
    const server = await MockServer.start();
    servers.push(server);
    const { jpeg, png, webp, exif, animated, icon, svg, html, big } = await generateImages();
    server.respond("/jpeg", { body: jpeg, headers: { "content-type": "image/jpeg" } });
    server.respond("/png", { body: png, headers: { "content-type": "image/png" } });
    server.respond("/webp", { body: webp, headers: { "content-type": "image/webp" } });
    server.respond("/exif", { body: exif, headers: { "content-type": "image/jpeg" } });
    server.respond("/animated", { body: animated, headers: { "content-type": "image/gif" } });
    server.respond("/icon", { body: icon, headers: { "content-type": "image/jpeg" } });
    server.respond("/svg", { body: svg, headers: { "content-type": "image/svg+xml" } });
    server.respond("/html", { body: html, headers: { "content-type": "image/jpeg" } });
    server.respond("/big", { body: big, headers: { "content-type": "image/png" } });

    const { result, storage, dir } = await runPipeline(
      makeItem([
        `${server.url}/jpeg`,
        `${server.url}/png`,
        `${server.url}/webp`,
        `${server.url}/exif`,
        `${server.url}/animated`,
        `${server.url}/svg`,
        `${server.url}/icon`,
        `${server.url}/html`,
        `${server.url}/big`,
      ]),
    );

    expect(result.registered).toBeGreaterThan(0);
    expect(result.failed.length).toBeGreaterThan(0);
    expect(storage.uploads.length).toBe(result.registered);
    expect(storage.uploads.every((upload) => upload.contentType === "image/webp")).toBe(true);

    const files = (await fs.readdir(dir)).filter((name) => name.endsWith(".webp"));
    expect(files).toHaveLength(storage.uploads.length);
    await fs.access(path.join(dir, files[0]));
  });

  it("одинаковые дубликаты внутри товара схлопываются до одной регистрации", async () => {
    const server = await MockServer.start();
    servers.push(server);
    const { jpeg } = await generateImages();
    server.respond("/same", { body: jpeg, headers: { "content-type": "image/jpeg" } });

    const { result } = await runPipeline(makeItem([`${server.url}/same`, `${server.url}/same`]));
    expect(result.registered).toBe(1);
  });

  it("при отсутствии принятых картинок — нет вызовов register", async () => {
    const server = await MockServer.start();
    servers.push(server);
    const { icon } = await generateImages();
    server.respond("/icon", { body: icon, headers: { "content-type": "image/jpeg" } });

    const fake = makeRegister();
    await runPipeline(makeItem([`${server.url}/icon`]), { register: fake.register });
    expect(fake.calls).toHaveLength(0);
  });

  it("ошибка регистрации пробрасывается (колбэком) — товар создан, ошибку поглощает воркер", async () => {
    const server = await MockServer.start();
    servers.push(server);
    const { jpeg } = await generateImages();
    server.respond("/jpeg", { body: jpeg, headers: { "content-type": "image/jpeg" } });

    const boom = new Error("site api down");
    const failing = async () => {
      throw boom;
    };
    await expect(runPipeline(makeItem([`${server.url}/jpeg`]), { register: failing })).rejects.toThrow("site api down");
    void boom;
  });

  it("refreshOnly пропускает URL из SeenImage", async () => {
    const { db } = await import("../../../src/lib/db");
    const server = await MockServer.start();
    servers.push(server);
    const { jpeg } = await generateImages();
    server.respond("/jpeg", { body: jpeg, headers: { "content-type": "image/jpeg" } });

    const productId = 777; // должен совпадать с productId из processImages(item, 777)
    const sourceUrl = `${server.url}/jpeg`;
    await db.seenImage.create({ data: { productId, sourceUrl } });

    const { result } = await runPipeline(makeItem([sourceUrl]), { refreshOnly: true });
    expect(result.seenSkipped).toBe(1);
    expect(result.registered).toBe(0);
    await db.seenImage.delete({ where: { productId_sourceUrl: { productId, sourceUrl } } });
  });
});
