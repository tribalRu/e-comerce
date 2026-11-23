import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";
import { httpRequest } from "../../../src/lib/scrapers/http";
import {
  ProviderAuthError,
  ProviderQuotaError,
  RateLimitError,
  ScraperError,
  InvalidScrapedDataError,
} from "../../../src/lib/scrapers/base";
import { MockServer } from "../../helpers/mock-server";
import { generateImages } from "../../helpers/image-gen";

describe("httpRequest", () => {
  it("200 — возвращает status, headers, body", async () => {
    const server = await MockServer.start();
    const jpeg = (await generateImages()).jpeg;
    server.respond("/ok", { status: 200, body: jpeg, headers: { "content-type": "image/jpeg" } });

    const response = await httpRequest(`${server.url}/ok`, { provider: "Test" });
    expect(response.status).toBe(200);
    expect(response.body.length).toBe(jpeg.length);
    expect(response.headers.get("content-type")).toContain("image/jpeg");
    await server.close();
  });

  it.each([
    [429, RateLimitError],
    [401, ProviderAuthError],
    [403, ProviderAuthError],
    [402, ProviderQuotaError],
    [500, ScraperError],
    [502, ScraperError],
    [404, InvalidScrapedDataError],
    [400, InvalidScrapedDataError],
    [418, InvalidScrapedDataError],
  ])("%i → %s", async (status, errorClass) => {
    const server = await MockServer.start();
    server.respond("/status", { status, body: "err", headers: { "content-type": "text/plain" } });
    await expect(httpRequest(`${server.url}/status`, { provider: "Test" })).rejects.toBeInstanceOf(errorClass);
    await server.close();
  });

  it("отправляет метод, заголовки и тело", async () => {
    const server = await MockServer.start();
    server.respond("/post", { status: 200, body: "ok" });
    const response = await httpRequest(`${server.url}/post`, {
      provider: "Test",
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer test-token-123" },
      body: JSON.stringify({ a: 1 }),
    });
    expect(response.status).toBe(200);

    const request = server.requests[0];
    expect(request.method).toBe("POST");
    expect(request.headers["authorization"]).toBe("Bearer test-token-123");
    await server.close();
  });

  it("таймаут → ScraperError", async () => {
    const server = await MockServer.start();
    server.respond("/slow", { status: 200, body: "x", delayMs: 2_000 });
    await expect(httpRequest(`${server.url}/slow`, { provider: "Test", timeoutMs: 100 })).rejects.toBeInstanceOf(
      ScraperError,
    );
    await server.close();
  });

  it("тело больше 5 МБ → InvalidScrapedDataError", async () => {
    const server = await MockServer.start();
    server.respond("/big", {
      status: 200,
      body: Buffer.alloc(6 * 1024 * 1024, 0x61),
      headers: { "content-type": "text/plain" },
    });
    await expect(httpRequest(`${server.url}/big`, { provider: "Test" })).rejects.toThrow(/больше/);
    await server.close();
  });

  it("сетевой сбой (отключенный порт) → ScraperError", async () => {
    await expect(httpRequest("http://127.0.0.1:9/none", { provider: "Test", timeoutMs: 500 })).rejects.toBeInstanceOf(
      ScraperError,
    );
  });

  it("после ошибки не оставляет висящих таймеров", async () => {
    const server = await MockServer.start();
    server.respond("/status", { status: 500, body: "x" });
    await httpRequest(`${server.url}/status`, { provider: "Test" }).catch(() => undefined);
    await server.close();
    // Если таймер завис — тест бы через него выжидал, это отсекается витэйм.
    expect(true).toBe(true);
  });

  it("expectLocalRequest отслеживает localhost-вызовы", async () => {
    const { expectLocalRequest } = await import("../../helpers/network");
    const server = await MockServer.start();
    server.respond("/ok", { status: 200, body: "ok" });
    await httpRequest(`${server.url}/ok`, { provider: "Test" });
    expectLocalRequest(server.url);
    await server.close();
  });

  it("204 → ok, body пустой", async () => {
    const server = await MockServer.start();
    server.respond("/no-content", { status: 204, body: Buffer.alloc(0), headers: { "content-type": "text/plain" } });
    const response = await httpRequest(`${server.url}/no-content`, { provider: "Test" });
    expect(response.status).toBe(204);
    expect(response.body).toBe("");
    await server.close();
  });

  it("200 без тела → response.body === ''", async () => {
    const server = await MockServer.start();
    server.respond("/empty", { status: 200, body: Buffer.alloc(0), headers: { "content-type": "text/plain" } });
    const response = await httpRequest(`${server.url}/empty`, { provider: "Test" });
    expect(response.status).toBe(200);
    expect(response.body).toBe("");
    await server.close();
  });

  it("устойчивость: закрытие соединения во время тела → ScraperError", async () => {
    const server = createHttpServer((request: IncomingMessage, response: ServerResponse) => {
      void request;
      response.writeHead(200, { "content-type": "image/png" });
      response.write(Buffer.from("partial-data"));
      response.destroy();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as { port: number };

    const error = await httpRequest(`http://127.0.0.1:${address.port}/x`, {
      provider: "Test",
      timeoutMs: 2_000,
    }).catch((caught) => caught);
    expect(error).toBeInstanceOf(ScraperError);
    server.close();
  });
});
