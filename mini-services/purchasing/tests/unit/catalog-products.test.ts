import http from "node:http";
import type { AddressInfo } from "node:net";
import { createHash, createHmac } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  CatalogServiceUnavailableError,
  fetchCatalogProducts,
} from "@/lib/catalog-products";

const SECRET = "test-catalog-secret-0123456789abcdef";
const previousSecret = process.env.INTERNAL_API_SECRET;
const previousUrl = process.env.SITE_INTERNAL_URL;

async function startServer(handler: http.RequestListener): Promise<{
  url: string;
  close: () => void;
}> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, close: () => server.close() };
}

afterEach(() => {
  if (previousSecret === undefined) delete process.env.INTERNAL_API_SECRET;
  else process.env.INTERNAL_API_SECRET = previousSecret;
  if (previousUrl === undefined) delete process.env.SITE_INTERNAL_URL;
  else process.env.SITE_INTERNAL_URL = previousUrl;
});

describe("клиент каталога сайта", () => {
  it("подписывает GET и возвращает позиции с дефолтами", async () => {
    let seenPath = "";
    let seenTimestamp = "";
    let seenSignature = "";
    const server = await startServer((request, response) => {
      seenPath = request.url ?? "";
      seenTimestamp = String(request.headers["x-internal-timestamp"] ?? "");
      seenSignature = String(request.headers["x-internal-signature"] ?? "");
      response.setHeader("content-type", "application/json");
      response.end(
        JSON.stringify({
          products: [
            {
              id: 2,
              name: "Кукла Барби",
              sourceName: "Barbie doll",
              sourceCodes: '{"amazon":"B1"}',
              status: "published",
            },
          ],
        }),
      );
    });
    process.env.SITE_INTERNAL_URL = server.url;
    process.env.INTERNAL_API_SECRET = SECRET;
    try {
      const products = await fetchCatalogProducts();
      expect(products).toEqual([
        {
          id: 2,
          name: "Кукла Барби",
          sourceName: "Barbie doll",
          sourceCodes: '{"amazon":"B1"}',
          status: "published",
        },
      ]);
      expect(seenPath).toBe("/api/internal/catalog/products");
      const bodyHash = createHash("sha256").update("").digest("hex");
      const expected = createHmac("sha256", SECRET)
        .update(`${seenTimestamp}.GET./api/internal/catalog/products.${bodyHash}`)
        .digest("hex");
      expect(seenSignature).toBe(expected);
    } finally {
      server.close();
    }
  });

  it("ошибка сервиса каталога → CatalogServiceUnavailableError", async () => {
    const server = await startServer((_request, response) => {
      response.statusCode = 503;
      response.end("{}");
    });
    process.env.SITE_INTERNAL_URL = server.url;
    process.env.INTERNAL_API_SECRET = SECRET;
    try {
      await expect(fetchCatalogProducts()).rejects.toBeInstanceOf(
        CatalogServiceUnavailableError,
      );
    } finally {
      server.close();
    }
  });
});
