import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import http from "node:http";
import type { Server } from "node:net";

/**
 * Поддельный importer для контрактных тестов сайта (Этап 8b, Часть B).
 *
 * HTTP-сервер на 127.0.0.1 (список запрещённых портов — как в импортёре 8a):
 *
 * - верификация HMAC-подписей (формула сайта: подпись по
 *   `${timestamp}.${METHOD}.${pathname}${search}.${sha256hex(body)}`) — неподписанные
 *   и плохие запросы — 401;
 * - внутренний API каталога: POST /api/internal/catalog/drafts (идемпотентность по
 *   sourceUrl), POST .../lookup, POST .../products/[id]/images (дедуп по url),
 *   PATCH .../products/[id]/scrape-data;
 * - прокси-маршруты /api/importer/imports[/[id]] — для тестов видимости через прокси
 *   (200 из каталога, 403 для id=2, 500 для id=5);
 * - POST /api/translate — перевод карточки (200 «переводчики не настроены» либо
 *   готовый перевод; задержка ответа задаётся setTranslateResult);
 * - POST /api/toybytoy — текст статьи toybytoy (задаётся setToybytoyResult);
 * - POST /api/sources/collect — сбор одного источника (задаётся setCollectResult);
 * - POST /api/candidates/1/choose — принятие фото-кандидата (задержка задаётся
 *   setCandidateChooseResult);
 * - GET/POST /api/spec-aliases, PUT/DELETE /api/spec-aliases/1 — ручной
 *   словарь EN→RU (DELETE → 204 без тела);
 * - injectDraftError(sourceUrl): следующий черновик по этому URL — 500.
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

/** Фиксированный алиас EN→RU в ответах фейкового importer'а. */
const SPEC_ALIAS_ITEM = {
  id: 1,
  field: "dollType",
  enValue: "Fashion Doll",
  ruValue: "Кукла моды",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

export class FakeImporter {
  private readonly server: Server;
  private readonly catalog = new Map<string, CatalogEntry>();
  private readonly products = new Map<number, string>();
  private readonly productImages = new Map<number, { url: string; isMain: boolean }[]>();
  private readonly scrapeData = new Map<number, Record<string, unknown>>();
  private readonly draftErrors = new Set<string>();
  private calls: Array<{ method: string; path: string; body: string }> = [];
  private translateResult: { status: number; body: unknown } = {
    status: 200,
    body: { translated: false, reason: "Переводчики не настроены" },
  };
  private translateDelayMs = 0;
  private candidateChooseResult: { status: number; body: unknown } = {
    status: 200,
    body: { candidateId: 1, status: "chosen", registered: 1 },
  };
  private candidateChooseDelayMs = 0;
  private toybytoyResult: { status: number; body: unknown } = {
    status: 200,
    body: { title: "", description: "" },
  };
  private toybytoyDelayMs = 0;
  private collectResult: { status: number; body: unknown } = {
    status: 200,
    body: {
      source: {
        source: "amazon",
        url: "",
        status: "ok",
        name: "",
        description: "",
        photos: [],
      },
    },
  };
  private collectDelayMs = 0;
  private specAliases: Array<{
    id: number;
    field: string;
    enValue: string;
    ruValue: string;
    createdAt: string;
    updatedAt: string;
  }> = [SPEC_ALIAS_ITEM];

  constructor(server: Server) {
    this.server = server;
  }

  static async start(): Promise<FakeImporter> {
    const server = http.createServer();
    const fake = new FakeImporter(server);
    const self = fake;

    server.on("request", async (request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      const chunks: Buffer[] = [];
      for await (const chunk of request) chunks.push(chunk as Buffer);
      const body = Buffer.concat(chunks).toString("utf8");
      const method = request.method ?? "GET";

      self.calls.push({ method, path: `${url.pathname}${url.search}`, body });

      if (!self.verifySignature(request, method, body)) {
        self.respondJson(response, 401, { error: { code: "UNAUTHORIZED", message: "Подпись неверна" } });
        return;
      }

      await self.handle(response, url, method, body);
    });

    for (let attempt = 0; attempt < 50; attempt += 1) {
      await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
      const address = server.address();
      if (address && typeof address === "object" && Number.isInteger(address.port) && address.port > 0 && !FORBIDDEN_PORTS.has(address.port)) {
        return fake;
      }
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
    throw new Error("Фейковый importer не смог подняться на валидном порту");
  }

  get url(): string {
    const address = this.server.address();
    if (!address || typeof address === "string") throw new Error("Фейковый importer не запущен");
    return `http://127.0.0.1:${address.port}`;
  }

  getCatalog(): CatalogEntry[] {
    return [...this.catalog.values()];
  }

  getCalls(): Array<{ method: string; path: string; body: string }> {
    return [...this.calls];
  }

  injectDraftError(sourceUrl: string): void {
    this.draftErrors.add(sourceUrl);
  }

  /** Ответ фейкового importer'а на POST /api/translate (задержка — для проверки таймаутов). */
  setTranslateResult(
    body: unknown,
    options?: { status?: number; delayMs?: number },
  ): void {
    this.translateResult = { status: options?.status ?? 200, body };
    this.translateDelayMs = options?.delayMs ?? 0;
  }

  /** Ответ фейкового importer'а на POST /api/candidates/1/choose. */
  setCandidateChooseResult(
    body: unknown,
    options?: { status?: number; delayMs?: number },
  ): void {
    this.candidateChooseResult = { status: options?.status ?? 200, body };
    this.candidateChooseDelayMs = options?.delayMs ?? 0;
  }

  /** Ответ фейкового importer'а на POST /api/toybytoy (текст статьи). */
  setToybytoyResult(
    body: unknown,
    options?: { status?: number; delayMs?: number },
  ): void {
    this.toybytoyResult = { status: options?.status ?? 200, body };
    this.toybytoyDelayMs = options?.delayMs ?? 0;
  }

  /** Ответ фейкового importer'а на POST /api/sources/collect (сбор источника). */
  setCollectResult(
    body: unknown,
    options?: { status?: number; delayMs?: number },
  ): void {
    this.collectResult = { status: options?.status ?? 200, body };
    this.collectDelayMs = options?.delayMs ?? 0;
  }

  /**
   * Заменить список ручных алиасов в ответах фейкового importer'а —
   * для проверки блокировок удаления/переименования справочника.
   */
  setSpecAliases(items: Array<{ field: string; ruValue: string; enValue?: string }>): void {
    this.specAliases = items.map((item, index) => ({
      id: index + 1,
      field: item.field,
      enValue: item.enValue ?? "Fashion Doll",
      ruValue: item.ruValue,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    }));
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
    throw new Error("Фейковый importer не смог перезапуститься на валидном порту");
  }

  private verifySignature(request: http.IncomingMessage, method: string, body: string): boolean {
    const secret = process.env.INTERNAL_API_SECRET;
    if (!secret) return false;
    const timestamp = request.headers["x-internal-timestamp"];
    const signature = request.headers["x-internal-signature"];
    if (typeof timestamp !== "string" || !/^\d{1,12}$/.test(timestamp)) return false;
    if (typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)) return false;
    const now = Math.floor(Date.now() / 1000);
    if (Math.abs(now - Number(timestamp)) > 60) return false;
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    const bodyHash = createHash("sha256").update(body).digest("hex");
    const payload = `${timestamp}.${method.toUpperCase()}.${url.pathname}${url.search}.${bodyHash}`;
    const expected = createHmac("sha256", secret).update(payload).digest("hex");
    return timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex"));
  }

  private async handle(response: http.ServerResponse, url: URL, method: string, body: string): Promise<void> {
    const segments = url.pathname.split("/").filter(Boolean);
    try {
      if (url.pathname === "/api/internal/catalog/drafts" && method === "POST") {
        this.handleDraft(response, body);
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
        this.handleRegisterImages(response, segments[5], body);
        return;
      }
      if (segments[4] === "products" && segments[6] === "scrape-data" && method === "PATCH") {
        this.scrapeData.set(Number(segments[5]), JSON.parse(body) as Record<string, unknown>);
        this.respondJson(response, 200, { productId: Number(segments[5]) });
        return;
      }
      if (pathnameProducts(url) && method === "GET") {
        const productId = Number(segments[5]);
        if (!this.products.has(productId)) {
          this.respondJson(response, 404, { error: { code: "NOT_FOUND", message: "Товар не найден" } });
          return;
        }
        this.respondJson(response, 200, {
          id: productId,
          sourceUrl: this.products.get(productId),
          status: "draft",
          images: this.productImages.get(productId) ?? [],
          scrapeData: this.scrapeData.get(productId) ?? {},
        });
        return;
      }
      if (url.pathname === "/api/imports" && method === "GET") {
        this.respondJson(response, 200, { imports: [{ id: 1, status: "pending", kind: "import", totalItems: 1 }] });
        return;
      }
      if (url.pathname === "/api/imports" && method === "POST") {
        const json = JSON.parse(body) as { urls?: string[]; totalItems?: number };
        this.respondJson(response, 200, {
          importId: 1,
          status: "pending",
          kind: "import",
          totalItems: json.urls ? json.urls.length : json.totalItems ?? 1,
          items: [{ id: 1, url: "https://amazon.com/dp/B12345", source: "amazon", status: "pending" }],
        });
        return;
      }
      if (url.pathname === "/api/imports/2" && method === "GET") {
        this.respondJson(response, 403, { error: { code: "FORBIDDEN", message: "Запрещено" } });
        return;
      }
      if (url.pathname === "/api/imports/5" && method === "GET") {
        this.respondJson(response, 500, { error: { code: "BOOM", message: "Сервер кинулся" } });
        return;
      }
      if (url.pathname === "/api/imports/1" && method === "GET") {
        this.respondJson(response, 200, { importId: 1, status: "pending", items: [] });
        return;
      }
      if (url.pathname === "/api/refresh" && method === "POST") {
        this.respondJson(response, 201, { importId: 7, status: "processing" });
        return;
      }
      if (url.pathname === "/api/translate" && method === "POST") {
        await delay(this.translateDelayMs);
        this.respondJson(response, this.translateResult.status, this.translateResult.body);
        return;
      }
      if (url.pathname === "/api/candidates/1/choose" && method === "POST") {
        await delay(this.candidateChooseDelayMs);
        this.respondJson(response, this.candidateChooseResult.status, this.candidateChooseResult.body);
        return;
      }
      if (url.pathname === "/api/toybytoy" && method === "POST") {
        await delay(this.toybytoyDelayMs);
        this.respondJson(response, this.toybytoyResult.status, this.toybytoyResult.body);
        return;
      }
      if (url.pathname === "/api/sources/collect" && method === "POST") {
        await delay(this.collectDelayMs);
        this.respondJson(response, this.collectResult.status, this.collectResult.body);
        return;
      }
      if (url.pathname === "/api/spec-aliases" && method === "GET") {
        this.respondJson(response, 200, { items: this.specAliases });
        return;
      }
      if (url.pathname === "/api/spec-aliases" && method === "POST") {
        const json = JSON.parse(body) as { field?: string; enValue?: string; ruValue?: string };
        this.respondJson(response, 201, {
          item: { ...SPEC_ALIAS_ITEM, field: json.field, enValue: json.enValue, ruValue: json.ruValue },
        });
        return;
      }
      if (url.pathname === "/api/spec-aliases/1" && method === "PUT") {
        const json = JSON.parse(body) as { enValue?: string; ruValue?: string };
        this.respondJson(response, 200, {
          item: {
            ...SPEC_ALIAS_ITEM,
            ...(json.enValue !== undefined ? { enValue: json.enValue } : {}),
            ...(json.ruValue !== undefined ? { ruValue: json.ruValue } : {}),
          },
        });
        return;
      }
      if (url.pathname === "/api/spec-aliases/1" && method === "DELETE") {
        response.writeHead(204);
        response.end();
        return;
      }
      this.respondJson(response, 404, { error: { code: "NOT_FOUND", message: "Маршрут не найден" } });
    } catch {
      this.respondJson(response, 400, { error: { code: "VALIDATION_ERROR", message: "Плохой JSON" } });
    }
  }

  private handleDraft(response: http.ServerResponse, body: string): void {
    const json = JSON.parse(body) as { sourceUrl: string };
    const sourceUrl = json.sourceUrl;
    if (this.draftErrors.delete(sourceUrl)) {
      this.respondJson(response, 500, { error: { code: "BOOM", message: "Черновик не создан" } });
      return;
    }
    const existing = this.catalog.get(sourceUrl);
    if (existing) {
      this.respondJson(response, 200, { productId: existing.id, existed: true });
      return;
    }
    const id = this.catalog.size + 1;
    this.catalog.set(sourceUrl, { id, sourceUrl });
    this.products.set(id, sourceUrl);
    this.productImages.set(id, []);
    this.scrapeData.set(id, {});
    this.respondJson(response, 201, { productId: id, existed: false });
  }

  private handleRegisterImages(response: http.ServerResponse, productId: string, body: string): void {
    const json = JSON.parse(body) as { images: { url: string; isMain: boolean }[] };
    const rows = this.productImages.get(Number(productId)) ?? [];
    const seen = new Set(rows.map((row) => row.url));
    let created = 0;
    for (const image of json.images) {
      if (seen.has(image.url)) continue;
      seen.add(image.url);
      rows.push(image);
      created += 1;
    }
    this.productImages.set(Number(productId), rows);
    const main = rows.find((row) => row.isMain);
    this.respondJson(response, 200, {
      productId: Number(productId),
      created,
      ignored: json.images.length - created,
      image: main?.url ?? "",
    });
  }

  private respondJson(response: http.ServerResponse, status: number, body: unknown): void {
    const text = JSON.stringify(body);
    response.writeHead(status, { "content-type": "application/json", "content-length": String(Buffer.byteLength(text)) });
    response.end(text);
  }
}

function pathnameProducts(url: URL): boolean {
  return url.pathname.startsWith("/api/internal/catalog/products/") && url.pathname.endsWith("/");
}

/** Задержка ответа фейкового importer'а (проверка таймаутов прокси). */
function delay(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}
