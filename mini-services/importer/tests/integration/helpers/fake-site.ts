import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import sharp from "sharp";
import http from "node:http";
import type { Server } from "node:net";

/** Реальная картинка для тестового сервера изображений (sharp-сгенерированный PNG). */
let IMAGE_BODY: Buffer = Buffer.alloc(0);

/**
 * Поддельный сайт (Этап 8b, Часть A) — in-memory каталог с правильной
 * проверкой HMAC-подписей (формула importer, src/lib/internal-auth.ts):
 *
 *   payload   = `${timestamp}.${METHOD}.${pathname}${search}.${sha256hex(body)}`
 *   signature = HMAC-SHA256(INTERNAL_API_SECRET, payload)
 *
 * Покрывает внутреннее API каталога (drafts/lookup/products/[id]/images/
 * products/[id]/scrape-data) и образ сервера изображений
 * (GET /images/<file> → image/jpeg с JPEG-magic).
 *
 * Возможности: stopAndRestart() — остановка и запуск на том же порту;
 * crashDuringImages() — разрыв соединения при следующем POST
 * /products/[id]/images (для сценария падения сайта посреди обработки).
 */

export const FORBIDDEN_PORTS = new Set<number>([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79,
  87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137,
  139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532,
  540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723,
  2049, 3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669,
  6697, 10080,
]);

interface CatalogEntry {
  id: number;
  sourceUrl: string;
}

interface ImageRow {
  url: string;
  sha256: string;
  sourceUrl?: string;
  isMain: boolean;
  sortOrder: number;
}

interface ScrapeCall {
  productId: number;
  data: Record<string, unknown>;
}

const JPEG_MAGIC = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);

export class FakeSite {
  private readonly server: Server;
  private catalog = new Map<string, CatalogEntry>();
  private products = new Map<number, { id: number; sourceUrl: string }>();
  private productImages = new Map<number, ImageRow[]>();
  private scrapeData = new Map<number, Record<string, unknown>>();
  private scrapeCalls: ScrapeCall[] = [];
  private draftCalls: string[] = [];
  private crashOnNextImagesRequest = false;

  private constructor(server: Server) {
    this.server = server;
  }

  static async start(): Promise<FakeSite> {
    const server = http.createServer();
    const fake = new FakeSite(server);
    IMAGE_BODY = await sharp({ create: { width: 320, height: 320, channels: 3, background: "#f0f0f0" } }).png().toBuffer();
    server.on("request", async (request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const body = Buffer.concat(chunks).toString("utf8");
      const method = request.method ?? "GET";
      const rawBody = body;
      // Изображения скачиваются напрямую без подписи — подписываем только API-маршруты.
      if (!url.pathname.startsWith("/images/") && !fake.verifySignature(request, method, url, body)) {
        fake.respondJson(response, 401, { error: { code: "UNAUTHORIZED", message: "Подпись неверна" } });
        return;
      }
      await fake.handle(response, url, method, rawBody);
    });

    for (let attempt = 0; attempt < 50; attempt += 1) {
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const address = server.address();
      if (address && typeof address === "object" && Number.isInteger(address.port) && address.port > 0 && !FORBIDDEN_PORTS.has(address.port)) {
        return fake;
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    throw new Error("Фейковый сайт не смог подняться на валидном порту");
  }

  get url(): string {
    const address = this.server.address();
    if (!address || typeof address === "string") throw new Error("Фейковый сайт не запущен");
    return `http://127.0.0.1:${address.port}`;
  }

  getCatalog(): CatalogEntry[] {
    return [...this.catalog.values()];
  }

  getScrapeCalls(): ScrapeCall[] {
    return [...this.scrapeCalls];
  }

  getProductImages(productId: number): ImageRow[] {
    return this.productImages.get(productId) ?? [];
  }

  getProduct(productId: number): { id: number; sourceUrl: string } | undefined {
    return this.products.get(productId);
  }

  crashDuringImages(): void {
    this.crashOnNextImagesRequest = true;
  }

  async stopAndRestart(): Promise<void> {
    await new Promise<void>((resolve, reject) => this.server.close((error) => (error ? reject(error) : resolve())));
    for (let attempt = 0; attempt < 50; attempt += 1) {
      await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
      const address = this.server.address();
      if (address && typeof address === "object" && Number.isInteger(address.port) && address.port > 0 && !FORBIDDEN_PORTS.has(address.port)) {
        return;
      }
      await new Promise<void>((resolve) => this.server.close(() => resolve()));
    }
    throw new Error("Фейковый сайт не смог перезапуститься");
  }

  close(): Promise<void> {
    return new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  /** HMAC-проверка по формуле importer: `${timestamp}.${METHOD}.${pathname}${search}.${sha256hex(body)}`. */
  private verifySignature(request: http.IncomingMessage, method: string, url: URL, body: string): boolean {
    const secret = process.env.INTERNAL_API_SECRET;
    if (!secret) return false;
    const timestamp = request.headers["x-internal-timestamp"];
    const signature = request.headers["x-internal-signature"];
    if (typeof timestamp !== "string" || !/^\d{1,12}$/.test(timestamp)) return false;
    if (typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)) return false;
    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - Number(timestamp)) > 60) return false;
    const bodyHash = createHash("sha256").update(body).digest("hex");
    const payload = `${timestamp}.${method.toUpperCase()}.${url.pathname}${url.search}.${bodyHash}`;
    const expected = createHmac("sha256", secret).update(payload).digest("hex");
    return timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex"));
  }

  /** Создаёт каталог-запись в поддельном сайте для тестов (по sourceUrl). */
  async createDraft(sourceUrl: string): Promise<CatalogEntry> {
    const existing = this.catalog.get(sourceUrl);
    if (existing) return existing;
    const id = this.catalog.size + 1;
    this.catalog.set(sourceUrl, { id, sourceUrl });
    this.products.set(id, { id, sourceUrl });
    this.productImages.set(id, []);
    this.scrapeData.set(id, {});
    return { id, sourceUrl };
  }

  private async handle(response: http.ServerResponse, url: URL, method: string, body: string): Promise<void> {
    const segments = url.pathname.split("/");
    try {
      if (url.pathname === "/api/internal/catalog/drafts" && method === "POST") {
        const json = JSON.parse(body) as { sourceUrl: string };
        this.draftCalls.push(json.sourceUrl);
        const existing = this.catalog.get(json.sourceUrl);
        if (existing) {
          this.respondJson(response, 200, { productId: existing.id, existed: true });
          return;
        }
        const id = this.catalog.size + 1;
        this.catalog.set(json.sourceUrl, { id, sourceUrl: json.sourceUrl });
        this.products.set(id, { id, sourceUrl: json.sourceUrl });
        this.productImages.set(id, []);
        this.scrapeData.set(id, {});
        this.respondJson(response, 201, { productId: id, existed: false });
        return;
      }
      if (url.pathname === "/api/internal/catalog/lookup" && method === "POST") {
        const json = JSON.parse(body) as { urls: string[] };
        const found: Record<string, number> = {};
        for (const candidate of json.urls) {
          const entry = this.catalog.get(candidate);
          if (entry) found[candidate] = entry.id;
        }
        this.respondJson(response, 200, { found });
        return;
      }
      if (segments[4] === "products" && segments[6] === "images" && method === "POST") {
        const productId = Number(segments[5]);
        if (this.crashOnNextImagesRequest) {
          this.crashOnNextImagesRequest = false;
          // Разрыв соединения — сайт «падает» посреди обработки; настоящая
          // перезагрузка сервера не требуется (повтор придёт по этому же URL).
          response.socket?.destroy();
          return;
        }
        const json = JSON.parse(body) as { images: ImageRow[] };
        const rows = this.productImages.get(productId) ?? [];
        const seen = new Set(rows.map((row) => row.url));
        let created = 0;
        for (const image of json.images) {
          if (seen.has(image.url)) continue;
          seen.add(image.url);
          rows.push(image);
          created += 1;
        }
        this.productImages.set(productId, rows);
        this.respondJson(response, 200, {
          productId,
          created,
          image: rows.find((row) => row.isMain)?.url ?? "",
        });
        return;
      }
      if (segments[4] === "products" && segments[6] === "scrape-data" && method === "PATCH") {
        const productId = Number(segments[5]);
        this.scrapeCalls.push({ productId, data: JSON.parse(body) as Record<string, unknown> });
        this.scrapeData.set(productId, JSON.parse(body) as Record<string, unknown>);
        this.respondJson(response, 200, { productId });
        return;
      }
      if (segments[4] === "products" && method === "GET") {
        const productId = Number(segments[5]);
        const product = this.products.get(productId);
        if (!product) {
          this.respondJson(response, 404, { error: { code: "NOT_FOUND", message: "Товар не найден" } });
          return;
        }
        this.respondJson(response, 200, {
          id: productId,
          sourceUrl: product.sourceUrl,
          status: "draft",
          images: this.productImages.get(productId) ?? [],
          scrapeData: this.scrapeData.get(productId) ?? {},
        });
        return;
      }
      if (url.pathname.startsWith("/images/")) {
        const headers = response.writeHead(200, {
          "content-type": "image/png",
          "content-length": String(IMAGE_BODY.length),
        });
        headers.end(IMAGE_BODY);
        return;
      }
      this.respondJson(response, 404, { error: { code: "NOT_FOUND", message: "Маршрут не найден" } });
    } catch {
      this.respondJson(response, 400, { error: { code: "VALIDATION_ERROR", message: "Плохой JSON" } });
    }
  }

  private respondJson(response: http.ServerResponse, status: number, body: unknown): void {
    const text = JSON.stringify(body);
    response.writeHead(status, { "content-type": "application/json", "content-length": String(Buffer.byteLength(text)) });
    response.end(text);
  }
}
