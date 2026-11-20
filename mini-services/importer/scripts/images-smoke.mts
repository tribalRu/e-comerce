// Смоук-тест image pipeline (Этап 6).
//
// Запуск из mini-services/importer:
//   bun run images:smoke
//   bun run images:smoke -- --slow-lock   (нужен Redis, ~40 с)
//
// Быстрый режим не требует Redis и внешней сети: все картинки отдаёт
// локальный HTTP-сервер. Медленный режим проверяет, что BullMQ не считает
// задачу stalled, пока processImages качает картинки с задержкой.

import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

process.env.NODE_ENV = "test";
process.env.IMAGE_ALLOW_PRIVATE_HOSTS = "true";
process.env.IMAGE_MAX_PER_ITEM = "8";

const { processImages, countReasons } = await import("../src/lib/images/index.ts");
const {
  assertSafeHttpUrl,
  createImageAgent,
  downloadImage,
  isForbiddenAddress,
} = await import("../src/lib/images/downloader.ts");
const { convertToWebp, ImageConversionError } = await import(
  "../src/lib/images/converter.ts"
);
const { LocalDiskStorage } = await import("../src/lib/storage/local.ts");
const { MockAgent } = await import("undici");

import type { Storage } from "../src/lib/storage/index.ts";
import type { RegisterImageInput } from "../src/lib/siteApi.ts";
import type { NormalizedItem } from "../src/lib/scrapers/base.ts";

const tempDirs: string[] = [];
let passed = 0;

function check(name: string): void {
  passed += 1;
  console.log(`PASS ${name}`);
}

function makeItem(urls: string[], sourceUrl = "https://source.example/dolls/x.html?token=secret"): NormalizedItem {
  return {
    name: "Test doll",
    sourceUrl,
    source: "youloveit",
    images: urls.map((url) => ({ url })),
  };
}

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

  const register: typeof import("../src/lib/siteApi.ts").registerImages = async (
    productId,
    images,
  ) => {
    calls.push(images);
    let created = 0;

    for (const image of images) {
      if (seen.has(image.sha256)) continue;
      seen.set(image.sha256, image);
      created += 1;
    }

    const main = [...seen.values()].find((image) => image.isMain)?.url ?? [...seen.values()][0]?.url ?? "";

    return { productId, created, image: main };
  };

  return { register, calls, seen };
}

async function runPipeline(
  item: NormalizedItem,
  options: { maxPerItem?: number; slow?: boolean } = {},
) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "importer-images-"));
  tempDirs.push(dir);

  const storage = new RecordingStorage(new LocalDiskStorage(dir));
  const fake = makeRegister();
  const started = Date.now();
  const result = await processImages(item, 777, {
    storage,
    register: fake.register,
    allowPrivateHosts: true,
    maxPerItem: options.maxPerItem,
    trackSeen: false,
  });

  return {
    result,
    storage,
    calls: fake.calls,
    seen: fake.seen,
    dir,
    elapsed: Date.now() - started,
  };
}

// --- Mock-сервер ------------------------------------------------------------

const jpeg = await sharp({
  create: { width: 800, height: 800, channels: 3, background: "#cc2211" },
}).jpeg({ quality: 90 }).toBuffer();
const png = await sharp({
  create: { width: 900, height: 700, channels: 4, background: "#22aa55" },
}).png().toBuffer();
const webp = await sharp({
  create: { width: 1000, height: 1000, channels: 3, background: "#2244cc" },
}).webp({ quality: 90 }).toBuffer();
const icon = await sharp({
  create: { width: 100, height: 100, channels: 3, background: "#000000" },
}).jpeg().toBuffer();
const exif = await sharp({
  create: { width: 1200, height: 600, channels: 3, background: "#884400" },
}).withMetadata({ orientation: 6 }).jpeg().toBuffer();

const gifWidth = 320;
const gifHeight = 240;
const frameChannels = 4;
const redFrame = Buffer.alloc(gifWidth * gifHeight * frameChannels);
const blueFrame = Buffer.alloc(gifWidth * gifHeight * frameChannels);
for (let index = 0; index < redFrame.length; index += 4) {
  redFrame[index] = 255;
  redFrame[index + 3] = 255;
  blueFrame[index + 2] = 255;
  blueFrame[index + 3] = 255;
}
const animatedGif = await sharp(Buffer.concat([redFrame, blueFrame]), {
  raw: {
    width: gifWidth,
    height: gifHeight * 2,
    channels: frameChannels,
    pageHeight: gifHeight,
  },
}).gif({ loop: 0, delay: [100, 100] }).toBuffer();

const big = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(11 * 1024 * 1024, 0x41),
]);
const svg = Buffer.from(
  '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="red"/></svg>',
);
const html = Buffer.from("<!doctype html><html><body>not an image</body></html>");

const slowImages = await Promise.all(
  Array.from({ length: 8 }, (_, index) =>
    sharp({
      create: {
        width: 500,
        height: 500,
        channels: 3,
        background: { r: 10 + index * 20, g: 60, b: 180 - index * 15 },
      },
    }).jpeg({ quality: 88 }).toBuffer(),
  ),
);

interface RequestLog {
  path: string;
  headers: IncomingMessage["headers"];
}

const requests: RequestLog[] = [];

const server = createServer(async (request: IncomingMessage, response: ServerResponse) => {
  const url = new URL(request.url ?? "/", "http://127.0.0.1");
  requests.push({ path: url.pathname + url.search, headers: request.headers });

  const send = (
    buffer: Buffer,
    contentType?: string,
    status = 200,
    extra: Record<string, string> = {},
  ) => {
    const headers: Record<string, string | number> = { "content-length": buffer.length, ...extra };
    if (contentType) headers["content-type"] = contentType;
    response.writeHead(status, headers);
    response.end(buffer);
  };

  switch (url.pathname) {
    case "/jpeg":
      send(jpeg, "image/jpeg");
      return;
    case "/png":
      send(png, "image/png");
      return;
    case "/webp":
      send(webp, "image/webp");
      return;
    case "/exif":
      send(exif, "image/jpeg");
      return;
    case "/animated.gif":
      send(animatedGif, "image/gif");
      return;
    case "/icon":
      send(icon, "image/jpeg");
      return;
    case "/big":
      send(big, "image/png");
      return;
    case "/svg":
      send(svg, "image/svg+xml");
      return;
    case "/html":
      send(html, "image/jpeg");
      return;
    case "/garbage":
      send(Buffer.from("plain text, definitely not an image"), "image/jpeg");
      return;
    // nginx YouLoveIt: .webp отдаётся без Content-Type.
    case "/webp-no-type":
      send(webp);
      return;
    case "/no-type-jpeg":
      send(jpeg);
      return;
    case "/octet-png":
      send(png, "application/octet-stream");
      return;
    case "/octet-html":
      send(html, "application/octet-stream");
      return;
    case "/octet-svg":
      send(svg, "application/octet-stream");
      return;
    case "/missing":
      send(Buffer.from("not found"), "text/plain", 404);
      return;
    case "/same-a":
    case "/same-b":
      send(jpeg, "image/jpeg");
      return;
    case "/redirect-private":
      response.writeHead(302, { location: "http://169.254.169.254/latest/meta-data" });
      response.end();
      return;
    case "/redirect-localhost":
      response.writeHead(302, { location: "http://localhost:1234/private" });
      response.end();
      return;
    case "/slow": {
      const delay = Number(url.searchParams.get("ms") ?? "1000");
      const index = Number(url.searchParams.get("i") ?? "0");
      await new Promise((resolve) => setTimeout(resolve, delay));
      send(slowImages[index] ?? jpeg, "image/jpeg");
      return;
    }
    default:
      send(Buffer.from("not found"), "text/plain", 404);
  }
});

await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const address = server.address();
if (!address || typeof address === "string") throw new Error("mock server did not bind");
const base = `http://127.0.0.1:${address.port}`;

try {
  // 1. Форматы, порядок, isMain, Referer/UA.
  {
    const item = makeItem([
      `${base}/jpeg`,
      `${base}/png`,
      `${base}/webp`,
      `${base}/exif`,
      `${base}/animated.gif`,
    ]);
    const run = await runPipeline(item);

    assert.equal(run.result.downloaded, 5);
    assert.equal(run.result.accepted, 5);
    assert.equal(run.result.registered, 5);
    assert.equal(run.result.failed.length, 0);
    assert.equal(run.calls.length, 1);
    assert.equal(run.calls[0].length, 5);

    run.calls[0].forEach((image, index) => {
      assert.equal(image.sortOrder, index);
      assert.equal(image.isMain, index === 0);
      assert.match(image.url, /^\/images\/uploads\/[a-f0-9]{64}\.webp$/);
      assert.match(image.sha256, /^[a-f0-9]{64}$/);
      assert.equal(image.url, `/images/uploads/${image.sha256}.webp`);
    });

    const files = (await readdir(run.dir)).filter((name) => name.endsWith(".webp"));
    assert.equal(files.length, 5);
    assert.ok(run.storage.uploads.every((upload) => upload.contentType === "image/webp"));

    const jpegRequest = requests.find((entry) => entry.path === "/jpeg");
    assert.ok(jpegRequest);
    assert.match(String(jpegRequest.headers["user-agent"]), /Mozilla\/5\.0/);
    assert.equal(jpegRequest.headers.referer, "https://source.example");

    const exifHash = run.calls[0][3].sha256;
    const exifMeta = await sharp(await readFile(path.join(run.dir, `${exifHash}.webp`))).metadata();
    assert.equal(exifMeta.format, "webp");
    assert.equal(exifMeta.width, 600);
    assert.equal(exifMeta.height, 1200);

    const gifHash = run.calls[0][4].sha256;
    const gifMeta = await sharp(await readFile(path.join(run.dir, `${gifHash}.webp`))).metadata();
    assert.equal(gifMeta.format, "webp");
    assert.equal(gifMeta.width, gifWidth);
    assert.equal(gifMeta.height, gifHeight);

    check("formats, order, isMain, full WebP, EXIF and GIF first frame");
    check("Referer is origin (without path/query), browser User-Agent");
  }

  // 2. Отбросы: иконка, svg, html, мусор под image/*, oversize, 404.
  {
    const item = makeItem([
      `${base}/icon`,
      `${base}/svg`,
      `${base}/html`,
      `${base}/garbage`,
      `${base}/big`,
      `${base}/missing`,
      `${base}/jpeg`,
    ]);
    const run = await runPipeline(item);

    assert.equal(run.result.accepted, 1);
    assert.equal(run.result.registered, 1);
    assert.deepEqual(countReasons(run.result.skipped), {
      "too_small (ct=image/jpeg)": 1,
    });
    assert.deepEqual(countReasons(run.result.failed), {
      "non_image_content_type (ct=image/svg+xml)": 1,
      "blocked_html (ct=image/jpeg)": 1,
      "unsupported_format (ct=image/jpeg)": 1,
      "too_large (ct=image/png)": 1,
      "http_404 (ct=text/plain)": 1,
    });
    assert.equal(run.calls[0].length, 1);

    check("rejects icon/svg/html/garbage/oversize/404 with reasons, keeps valid image");
  }

  // 2b. Общий/отсутствующий Content-Type принимается только по magic bytes.
  {
    const run = await runPipeline(
      makeItem([
        `${base}/webp-no-type`,
        `${base}/octet-png`,
        `${base}/no-type-jpeg`,
        `${base}/octet-html`,
        `${base}/octet-svg`,
      ]),
    );

    assert.equal(run.result.accepted, 3);
    assert.equal(run.result.registered, 3);
    assert.equal(run.calls[0].length, 3);
    assert.equal(run.calls[0][0].isMain, true);
    assert.equal(countReasons(run.result.failed)["blocked_html (ct=application/octet-stream)"], 1);
    assert.equal(countReasons(run.result.failed)["unsupported_format (ct=application/octet-stream)"], 1);

    check("generic/missing Content-Type accepted only with valid magic (HTML/SVG rejected)");
  }

  // 3. Дубликаты по sha256 и пустой результат.
  {
    const run = await runPipeline(
      makeItem([
        `${base}/jpeg`,
        `${base}/jpeg`,
        `${base}/same-a`,
        `${base}/same-b`,
      ]),
    );

    assert.equal(run.result.accepted, 1);
    assert.equal(run.result.registered, 1);
    assert.equal(countReasons(run.result.skipped)["duplicate (ct=image/jpeg)"], 3);
    assert.equal((await readdir(run.dir)).filter((name) => name.endsWith(".webp")).length, 1);

    const empty = await runPipeline(makeItem([`${base}/icon`, `${base}/svg`]));
    assert.equal(empty.result.accepted, 0);
    assert.equal(empty.calls.length, 0);
    assert.equal(empty.result.registered, 0);

    check("duplicates by sha256 collapse; no valid images means no registration");
  }

  // 4. Окно кандидатов 2 × лимита и порядок.
  {
    const run = await runPipeline(
      makeItem([
        `${base}/icon`,
        `${base}/icon`,
        `${base}/jpeg`,
        `${base}/png`,
        `${base}/webp`,
      ]),
      { maxPerItem: 2 },
    );

    assert.equal(run.result.considered, 4);
    assert.equal(run.result.accepted, 2);
    assert.equal(run.calls[0].length, 2);
    assert.equal(run.calls[0][0].isMain, true);

    check("candidate window stops at 2 × IMAGE_MAX_PER_ITEM");
  }

  // 5. Повторный вызов не создаёт дублей у сайта и файлов.
  {
    const item = makeItem([`${base}/jpeg`, `${base}/png`]);
    const dir = await mkdtemp(path.join(os.tmpdir(), "importer-images-"));
    tempDirs.push(dir);
    const storage = new LocalDiskStorage(dir);
    const fake = makeRegister();

    const first = await processImages(item, 900, {
      storage,
      register: fake.register,
      allowPrivateHosts: true,
    });
    const filesAfterFirst = (await readdir(dir)).filter((name) => name.endsWith(".webp")).length;
    const second = await processImages(item, 900, {
      storage,
      register: fake.register,
      allowPrivateHosts: true,
    });
    const filesAfterSecond = (await readdir(dir)).filter((name) => name.endsWith(".webp")).length;

    assert.equal(first.registered, 2);
    assert.equal(second.registered, 0);
    assert.equal(fake.seen.size, 2);
    assert.equal(filesAfterFirst, 2);
    assert.equal(filesAfterSecond, 2);

    check("repeated processImages is idempotent (site dedupe by sha256)");
  }

  // 6. SSRF: литералы и производные формы.
  {
    const blocked = [
      "http://127.0.0.1/x",
      "http://localhost/x",
      "http://10.0.0.1/x",
      "http://169.254.169.254/latest/meta-data",
      "http://[::1]/x",
      "http://2130706433/x",
      "http://0x7f000001/x",
      "http://[::ffff:127.0.0.1]/x",
      "http://[::ffff:7f00:1]/x",
      "http://0.0.0.0/x",
    ];

    for (const url of blocked) {
      assert.throws(
        () => assertSafeHttpUrl(url, false),
        (error: unknown) =>
          error instanceof Error && "reason" in error && (error as { reason: string }).reason === "ssrf_blocked",
        url,
      );
    }

    assert.equal(isForbiddenAddress("172.16.0.1"), true);
    assert.equal(isForbiddenAddress("172.31.255.255"), true);
    assert.equal(isForbiddenAddress("100.64.0.1"), true);
    assert.equal(isForbiddenAddress("192.168.1.1"), true);
    assert.equal(isForbiddenAddress("fc00::1"), true);
    assert.equal(isForbiddenAddress("fe80::1"), true);
    assert.equal(isForbiddenAddress("93.184.216.34"), false);

    for (const url of ["http://127.0.0.1/x", "http://localhost/x", "http://[::1]/x"]) {
      await assert.rejects(
        downloadImage(url, { referer: "https://source.example", allowPrivateHosts: false }),
        (error: unknown) =>
          error instanceof Error && "reason" in error && (error as { reason: string }).reason === "ssrf_blocked",
      );
    }

    check("SSRF blocks IP literals, localhost, decimal/hex and IPv4-mapped forms");
  }

  // 7. DNS-в-приватный адрес и редирект на приватный.
  {
    const agent = createImageAgent(false, async () => [
      { address: "10.0.0.1", family: 4 },
    ]);

    try {
      await assert.rejects(
        downloadImage("http://private.example/image.jpg", {
          referer: "https://source.example",
          allowPrivateHosts: false,
          dispatcher: agent,
        }),
        (error: unknown) =>
          error instanceof Error && "reason" in error && (error as { reason: string }).reason === "ssrf_blocked",
      );
    } finally {
      await agent.close();
    }

    for (const route of ["/redirect-private", "/redirect-localhost"]) {
      const mock = new MockAgent();
      mock.disableNetConnect();
      mock
        .get("http://public.example")
        .intercept({ path: route, method: "GET" })
        .reply(302, "", {
          headers: {
            location:
              route === "/redirect-private"
                ? "http://169.254.169.254/latest/meta-data"
                : "http://localhost:1234/private",
          },
        });

      try {
        await assert.rejects(
          downloadImage(`http://public.example${route}`, {
            referer: "https://source.example",
            allowPrivateHosts: false,
            dispatcher: mock,
          }),
          (error: unknown) =>
            error instanceof Error && "reason" in error && (error as { reason: string }).reason === "ssrf_blocked",
        );
      } finally {
        await mock.close();
      }
    }

    check("SSRF blocks DNS-to-private and public→private redirects");
  }

  // 8. Converter: маленькая картинка — нормальный отказ.
  {
    await assert.rejects(
      convertToWebp(icon),
      (error: unknown) =>
        error instanceof ImageConversionError &&
        error.reason === "too_small",
    );

    check("converter rejects images with short side below 200 px");
  }

  // 9. Ошибка регистрации пробрасывается из processImages: воркер обязан
  // её проглотить, чтобы created-элемент не ушёл в повтор.
  {
    const dir = await mkdtemp(path.join(os.tmpdir(), "importer-images-"));
    tempDirs.push(dir);
    const storage = new LocalDiskStorage(dir);

    await assert.rejects(
      processImages(makeItem([`${base}/jpeg`]), 901, {
        storage,
        register: async () => {
          throw new Error("site is down");
        },
        allowPrivateHosts: true,
      }),
      /site is down/,
    );

    const files = (await readdir(dir)).filter((name) => name.endsWith(".webp"));
    assert.equal(files.length, 1);

    check("registration failure propagates after files are stored (worker catches it)");
  }

  if (process.argv.includes("--slow-lock")) {
    await runSlowLockCheck();
  }

  console.log(`\n${passed} checks passed`);
} finally {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await Promise.all(tempDirs.map((dir) => rm(dir, { recursive: true, force: true })));

  // Файлы в public/images/uploads тест не создаёт: LocalDiskStorage пишет
  // во временный каталог. Проверка на всякий случай — только информационная.
  const publicDir = path.resolve(process.cwd(), "../../public/images/uploads");
  void publicDir;
  void stat;
}

async function runSlowLockCheck(): Promise<void> {
  const IORedis = (await import("ioredis")).default;
  const { Queue, QueueEvents, Worker } = await import("bullmq");
  const prefix = "images-smoke-lock";
  const queueName = "image-lock";
  const connection = new IORedis(process.env.REDIS_URL ?? "redis://127.0.0.1:6379", {
    maxRetriesPerRequest: null,
  });
  const queue = new Queue(queueName, { connection, prefix });
  const events = new QueueEvents(queueName, { connection, prefix });
  const stalled: string[] = [];

  const worker = new Worker(
    queueName,
    async () => {
      const item = makeItem(
        Array.from({ length: 8 }, (_, index) => `${base}/slow?ms=12000&i=${index}`),
      );
      const run = await runPipeline(item, { maxPerItem: 8 });
      assert.equal(run.result.accepted, 8);
      return { accepted: run.result.accepted };
    },
    {
      connection,
      prefix,
      concurrency: 1,
      lockDuration: 120_000,
      stalledInterval: 30_000,
    },
  );

  worker.on("stalled", (jobId) => stalled.push(jobId));

  try {
    const job = await queue.add("slow", {}, { jobId: "slow-lock-1" });
    const result = await job.waitUntilFinished(events, 180_000);

    assert.deepEqual(result, { accepted: 8 });
    assert.equal(await job.getState(), "completed");
    assert.deepEqual(stalled, []);

    check("slow mock (8 × 12 s) does not cause stalled with lockDuration 120 s");
  } finally {
    await worker.close();
    await events.close();
    await queue.close();
    await connection.quit();
  }
}
