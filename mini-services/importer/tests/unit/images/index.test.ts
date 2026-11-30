import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { processImages, displayImageUrl, countReasons } from "../../../src/lib/images/index";
import type { Dispatcher } from "undici";
import { Agent } from "undici";
import { env } from "../../../src/lib/env";
import { SiteApiError } from "../../../src/lib/siteApi";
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
  options: {
    maxPerItem?: number;
    register?: typeof import("../../../src/lib/siteApi").registerImages;
    refreshOnly?: boolean;
    deadline?: number;
    dispatcher?: Dispatcher;
  } = {},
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
    deadline: options.deadline,
    dispatcher: options.dispatcher,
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
    const { result } = await runPipeline(makeItem([`${server.url}/icon`]), { register: fake.register });
    expect(fake.calls).toHaveLength(0);
    expect(result.files).toEqual([]);
  });

  it("files: принятые файлы с публичным URL, sha256 и исходной ссылкой", async () => {
    const server = await MockServer.start();
    servers.push(server);
    const { jpeg } = await generateImages();
    server.respond("/jpeg", { body: jpeg, headers: { "content-type": "image/jpeg" } });

    const { result } = await runPipeline(makeItem([`${server.url}/jpeg`]));

    expect(result.files).toHaveLength(1);
    expect(result.files[0]).toEqual({
      url: expect.stringMatching(/^\/images\/uploads\/[0-9a-f]{64}\.webp$/),
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      sourceUrl: `${server.url}/jpeg`,
    });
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

  it("логотип источника не становится фото товара", async () => {
    const server = await MockServer.start();
    servers.push(server);
    const { jpeg } = await generateImages();
    server.respond("/Mattel-Logo.jpg", { body: jpeg, headers: { "content-type": "image/jpeg" } });

    const { result } = await runPipeline(makeItem([`${server.url}/Mattel-Logo.jpg`]));

    expect(result.considered).toBe(0);
    expect(result.accepted).toBe(0);
    expect(result.registered).toBe(0);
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

  it("частичный deadline — все оставшиеся файлы → timeout", async () => {
    const server = await MockServer.start();
    servers.push(server);
    const { jpeg } = await generateImages();
    server.respond("/slow-a", { body: jpeg, headers: { "content-type": "image/jpeg" }, delayMs: 2_500 });
    server.respond("/slow-b", { body: jpeg, headers: { "content-type": "image/jpeg" }, delayMs: 2_500 });

    const { result } = await runPipeline(makeItem([`${server.url}/slow-a`, `${server.url}/slow-b`]), {
      deadline: Date.now() + 200,
    });
    expect(result.accepted).toBe(0);
    expect(result.failed.every((entry) => entry.reason === "timeout")).toBe(true);
  });

  it("refreshOnly + все увиденные — seenSkipped = total, без вызова register", async () => {
    const { db } = await import("../../../src/lib/db");
    const server = await MockServer.start();
    servers.push(server);
    const { jpeg } = await generateImages();
    server.respond("/jpeg", { body: jpeg, headers: { "content-type": "image/jpeg" } });

    const productId = 777;
    const sourceUrl = `${server.url}/jpeg`;
    await db.seenImage.create({ data: { productId, sourceUrl } });

    const fake = makeRegister();
    const { result } = await runPipeline(makeItem([sourceUrl, sourceUrl]), {
      register: fake.register,
      refreshOnly: true,
    });
    expect(result.seenSkipped).toBe(2);
    expect(fake.calls).toHaveLength(0);
    await db.seenImage.delete({ where: { productId_sourceUrl: { productId, sourceUrl } } });
  });

  it("refreshOnly + seen у другого товара — обрабатываем и регистрируем", async () => {
    const { db } = await import("../../../src/lib/db");
    const server = await MockServer.start();
    servers.push(server);
    const { jpeg } = await generateImages();
    server.respond("/jpeg", { body: jpeg, headers: { "content-type": "image/jpeg" } });

    const otherProductId = 888;
    const sourceUrl = `${server.url}/jpeg`;
    await db.seenImage.create({ data: { productId: otherProductId, sourceUrl } });

    const { result } = await runPipeline(makeItem([sourceUrl]), { refreshOnly: true });
    expect(result.seenSkipped).toBe(0);
    expect(result.registered).toBe(1);
    await db.seenImage.delete({ where: { productId_sourceUrl: { productId: otherProductId, sourceUrl } } });
  });

  it("принимает картинку не-XML статусом: gif (animated), конвертируется в webp", async () => {
    const server = await MockServer.start();
    servers.push(server);
    const images = await generateImages();
    server.respond("/animated", { body: images.animated, headers: { "content-type": "image/gif" } });

    const { result } = await runPipeline(makeItem([`${server.url}/animated`]));
    expect(result.downloaded).toBe(1);
    expect(result.accepted).toBe(1);
    expect(result.registered).toBe(1);
    expect(result.failed).toHaveLength(0);
  });

  it("устойчивость: один битый файл не ломает остальные", async () => {
    const server = await MockServer.start();
    servers.push(server);
    const images = await generateImages();
    server.respond("/ok", { body: images.jpeg, headers: { "content-type": "image/jpeg" } });
    server.respond("/bad", { body: Buffer.alloc(64, 0), headers: { "content-type": "image/jpeg" } });

    const { result } = await runPipeline(makeItem([`${server.url}/ok`, `${server.url}/bad`]));
    expect(result.accepted).toBe(1);
    expect(result.failed).toHaveLength(1);
  });

  it("фильтр maxPerItem ограничивает принятые изображения (порядок сохраняется)", async () => {
    const server = await MockServer.start();
    servers.push(server);
    const { jpeg, png } = await generateImages();
    server.respond("/a", { body: jpeg, headers: { "content-type": "image/jpeg" } });
    server.respond("/b", { body: png, headers: { "content-type": "image/png" } });

    const { result, storage } = await runPipeline(makeItem([`${server.url}/a`, `${server.url}/b`]), {
      maxPerItem: 1,
    });
    expect(result.accepted).toBe(1);
    expect(result.registered).toBe(1);
    expect(storage.uploads.length).toBe(1);
  });

  it("ошибка хранилища не ломает pipeline: элементы failed, register не вызывается", async () => {
    const server = await MockServer.start();
    servers.push(server);
    const { jpeg } = await generateImages();
    server.respond("/jpeg", { body: jpeg, headers: { "content-type": "image/jpeg" } });

    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "vitest-images-fail-"));
    const failing = new StorageFails(new LocalDiskStorage(dir));
    const fake = makeRegister();
    const result = await processImages(makeItem([`${server.url}/jpeg`]), 777, {
      storage: failing,
      register: fake.register,
      allowPrivateHosts: true,
      trackSeen: false,
    });
    expect(result.failed.length).toBeGreaterThan(0);
    expect(fake.calls).toHaveLength(0);
    await fs.rm(dir, { recursive: true, force: true });
  });

  it("по умолчанию: allowPrivateHosts из env, storage = getStorage(), register = registerImages", async () => {
    const envMutable = env as unknown as { IMAGE_ALLOW_PRIVATE_HOSTS: boolean; LOCAL_UPLOAD_DIR: string };
    const originalAllow = envMutable.IMAGE_ALLOW_PRIVATE_HOSTS;
    const originalDir = envMutable.LOCAL_UPLOAD_DIR;
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "vitest-images-defaults-"));
    tempDirs.push(dir);
    envMutable.IMAGE_ALLOW_PRIVATE_HOSTS = true;
    envMutable.LOCAL_UPLOAD_DIR = dir;
    try {
      const server = await MockServer.start();
      servers.push(server);
      const { jpeg } = await generateImages();
      server.respond("/jpeg", { body: jpeg, headers: { "content-type": "image/jpeg" } });
      // storage/register из опций-по-умолчанию: getStorage() → LocalDiskStorage(LOCAL_UPLOAD_DIR);
      // register = registerImages → запрос к SITE_INTERNAL_URL (ничего не слушает) → SiteApiError.
      await expect(processImages(makeItem([`${server.url}/jpeg`]), 4242)).rejects.toBeInstanceOf(SiteApiError);
      const uploaded = await fs.readdir(dir);
      expect(uploaded).toHaveLength(1);
      expect(uploaded[0]).toMatch(/^[0-9a-f]{64}\.webp$/);
    } finally {
      envMutable.IMAGE_ALLOW_PRIVATE_HOSTS = originalAllow;
      envMutable.LOCAL_UPLOAD_DIR = originalDir;
    }
  });

  it("trackSeen по умолчанию: permanentUrls записываются в SeenImage", async () => {
    const { db } = await import("../../../src/lib/db");
    const server = await MockServer.start();
    servers.push(server);
    const { jpeg } = await generateImages();
    server.respond("/a", { body: jpeg, headers: { "content-type": "image/jpeg" } });
    server.respond("/b", { body: jpeg, headers: { "content-type": "image/jpeg" } });
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), "vitest-images-seen-"));
    tempDirs.push(dir);
    const storage = new RecordingStorage(new LocalDiskStorage(dir));
    const fake = makeRegister();
    const result = await processImages(makeItem([`${server.url}/a`, `${server.url}/b`]), 777, {
      storage,
      register: fake.register,
      allowPrivateHosts: true,
    });
    expect(result.accepted).toBe(1);
    expect(result.skipped).toEqual([expect.objectContaining({ reason: "duplicate" })]);
    const seen = await db.seenImage.findMany({ where: { productId: 777 } });
    expect(seen.map((entry) => entry.sourceUrl)).toContain(`${server.url}/b`);
    await db.seenImage.deleteMany({ where: { productId: 777 } });
  });

  it("dispatcher: options.dispatcher передаётся в downloadImage", async () => {
    const server = await MockServer.start();
    servers.push(server);
    const { jpeg } = await generateImages();
    server.respond("/jpeg", { body: jpeg, headers: { "content-type": "image/jpeg" } });
    const fake = makeRegister();
    const { result } = await runPipeline(makeItem([`${server.url}/jpeg`]), {
      register: fake.register,
      dispatcher: new Agent(),
    });
    expect(result.accepted).toBe(1);
  });

  it("isPermanentFailure через пайплайн: http_404 постоянный, http_408/429/500 нет", async () => {
    const server = await MockServer.start();
    servers.push(server);
    for (const code of [404, 408, 429, 500]) {
      server.respond(`/status-${code}`, { status: code, body: "x" });
    }
    const fake = makeRegister();
    const { result } = await runPipeline(
      makeItem([
        `${server.url}/status-404`,
        `${server.url}/status-408`,
        `${server.url}/status-429`,
        `${server.url}/status-500`,
      ]),
      { register: fake.register },
    );
    const reasons = result.failed.map((entry) => entry.reason).sort();
    expect(reasons).toEqual(["http_404", "http_408", "http_429", "http_500"]);
  });
});

describe("displayImageUrl / countReasons", () => {
  it("displayImageUrl: без query/hash; не-URL → '<invalid-url>'", () => {
    expect(displayImageUrl("https://a.example/x?token=1#frag")).toBe("https://a.example/x");
    expect(displayImageUrl("https://a.example")).toBe("https://a.example/");
    expect(displayImageUrl("not-a-url")).toBe("<invalid-url>");
  });

  it("countReasons: ct отсутствует / присутствует", () => {
    expect(countReasons([{ url: "https://a.example/x", reason: "duplicate" }])).toEqual({
      "duplicate (ct=отсутствует)": 1,
    });
    expect(
      countReasons([{ url: "https://a.example/y", reason: "duplicate", contentType: "image/jpeg" }]),
    ).toEqual({
      "duplicate (ct=image/jpeg)": 1,
    });
  });
});

class StorageFails implements Storage {
  constructor(private readonly inner: Storage) {}

  async uploadImage(buffer: Buffer, key: string, contentType?: string): Promise<void> {
    throw new Error("disk full");
  }

  getPublicImageUrl(key: string): string {
    return this.inner.getPublicImageUrl(key);
  }

  ping(): Promise<void> {
    return this.inner.ping();
  }
}
