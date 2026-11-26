import { describe, expect, it } from "vitest";
import { createHash, createHmac } from "node:crypto";
import { readInternalBody } from "@/lib/internal-auth";

/**
 * Контракт подписи внутреннего API каталога (src/lib/internal-auth.ts):
 *
 *   payload   = `${timestamp}.${METHOD}.${pathname}${search}.${sha256hex(body)}`
 *   signature = HMAC-SHA256(INTERNAL_API_SECRET, payload)
 *
 * Секрет задаётся в tests/setup.ts до импорта кода приложения.
 */
const SECRET = process.env.INTERNAL_API_SECRET as string;

function signedHeaders(
  method: string,
  url: URL,
  body: string,
  timestamp: number = Math.floor(Date.now() / 1000),
): Headers {
  const bodyHash = createHash("sha256").update(body).digest("hex");
  const payload = `${timestamp}.${method.toUpperCase()}.${url.pathname}${url.search}.${bodyHash}`;
  return new Headers({
    "content-type": "application/json",
    "x-internal-timestamp": String(timestamp),
    "x-internal-signature": createHmac("sha256", SECRET).update(payload).digest("hex"),
  });
}

function request(method: string, path: string, body = ""): Request {
  const url = new URL(path, "http://127.0.0.1:3000");
  return new Request(url, {
    method,
    headers: signedHeaders(method, url, body),
    body: method === "GET" ? undefined : body,
  });
}

describe("readInternalBody — HMAC внутреннего API каталога", () => {
  it("принимает корректную подпись (без query)", async () => {
    const result = await readInternalBody(request("POST", "/api/internal/catalog/lookup", '{"urls":[]}'));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.body).toBe('{"urls":[]}');
  });

  it("принимает корректную подпись с query-строкой", async () => {
    const result = await readInternalBody(request("POST", "/api/internal/catalog/lookup?debug=0", "{}"));
    expect(result.ok).toBe(true);
  });

  it("query покрыта подписью: подмена query → 401", async () => {
    const signed = request("POST", "/api/internal/catalog/lookup?scope=all", "{}");
    const tampered = new Request(
      new URL("/api/internal/catalog/lookup?scope=drafts", "http://127.0.0.1:3000"),
      { method: "POST", headers: signed.headers, body: "{}" },
    );

    const result = await readInternalBody(tampered);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it("подмена тела → 401", async () => {
    const signed = request("POST", "/api/internal/catalog/lookup", '{"urls":[]}');
    const tampered = new Request(
      new URL("/api/internal/catalog/lookup", "http://127.0.0.1:3000"),
      { method: "POST", headers: signed.headers, body: '{"urls":["https://a"]}' },
    );

    const result = await readInternalBody(tampered);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it("подмена пути → 401", async () => {
    const signed = request("POST", "/api/internal/catalog/lookup", "{}");
    const tampered = new Request(
      new URL("/api/internal/catalog/drafts", "http://127.0.0.1:3000"),
      { method: "POST", headers: signed.headers, body: "{}" },
    );

    const result = await readInternalBody(tampered);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it("просроченный timestamp → 401", async () => {
    const url = new URL("/api/internal/catalog/lookup", "http://127.0.0.1:3000");
    const stale = Math.floor(Date.now() / 1000) - 120;
    const signed = new Request(url, {
      method: "POST",
      headers: signedHeaders("POST", url, "{}", stale),
      body: "{}",
    });

    const result = await readInternalBody(signed);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it("нет заголовков подписи → 401", async () => {
    const result = await readInternalBody(
      new Request(new URL("/api/internal/catalog/lookup", "http://127.0.0.1:3000"), {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it("неверная подпись → 401", async () => {
    const url = new URL("/api/internal/catalog/lookup", "http://127.0.0.1:3000");
    const headers = signedHeaders("POST", url, "{}");
    headers.set("x-internal-signature", "0".repeat(64));

    const result = await readInternalBody(
      new Request(url, { method: "POST", headers, body: "{}" }),
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it("короткий секрет → 503 (API недоступен, а не 401)", async () => {
    const original = process.env.INTERNAL_API_SECRET;
    process.env.INTERNAL_API_SECRET = "short";
    try {
      const result = await readInternalBody(request("POST", "/api/internal/catalog/lookup", "{}"));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.response.status).toBe(503);
    } finally {
      process.env.INTERNAL_API_SECRET = original;
    }
  });
});
