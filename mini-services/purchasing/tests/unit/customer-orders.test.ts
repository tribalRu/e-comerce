import http from "node:http";
import type { AddressInfo } from "node:net";
import { createHash, createHmac } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import {
  fetchCustomerOrderPositions,
  OrdersServiceUnavailableError,
} from "@/lib/customer-orders";

const SECRET = "test-orders-secret-0123456789abcdef";
const previousSecret = process.env.INTERNAL_API_SECRET;
const previousUrl = process.env.ORDERS_URL;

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
  if (previousUrl === undefined) delete process.env.ORDERS_URL;
  else process.env.ORDERS_URL = previousUrl;
});

describe("клиент заказов покупателей", () => {
  it("подписывает GET и валидирует ответ orders", async () => {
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
          items: [
            {
              productId: 7,
              name: "Barbie doll",
              codes: [{ key: "amazon", label: "Amazon", values: ["B1"] }],
              quantity: 3,
            },
          ],
        }),
      );
    });
    process.env.ORDERS_URL = server.url;
    process.env.INTERNAL_API_SECRET = SECRET;
    try {
      const items = await fetchCustomerOrderPositions();
      expect(items).toEqual([
        {
          productId: 7,
          name: "Barbie doll",
          codes: [{ key: "amazon", label: "Amazon", values: ["B1"] }],
          quantity: 3,
        },
      ]);
      expect(seenPath).toBe("/api/internal/orders/customer-positions");
      const bodyHash = createHash("sha256").update("").digest("hex");
      const expected = createHmac("sha256", SECRET)
        .update(`${seenTimestamp}.GET./api/internal/orders/customer-positions.${bodyHash}`)
        .digest("hex");
      expect(seenSignature).toBe(expected);
    } finally {
      server.close();
    }
  });

  it("ошибка сервиса orders → OrdersServiceUnavailableError", async () => {
    const server = await startServer((_request, response) => {
      response.statusCode = 503;
      response.end("{}");
    });
    process.env.ORDERS_URL = server.url;
    process.env.INTERNAL_API_SECRET = SECRET;
    try {
      await expect(fetchCustomerOrderPositions()).rejects.toBeInstanceOf(
        OrdersServiceUnavailableError,
      );
    } finally {
      server.close();
    }
  });
});
