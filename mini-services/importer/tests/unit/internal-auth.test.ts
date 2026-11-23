import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  INTERNAL_TIMESTAMP_HEADER,
  INTERNAL_SIGNATURE_HEADER,
  MAX_SIGNED_BODY_BYTES,
  readSignedBody,
} from "../../src/lib/internal-auth";
import { env } from "../../src/lib/env";
import { forgeSignature, makeSignedRequest } from "../helpers/signed";

async function requestWith(
  parts: ReturnType<typeof makeSignedRequest>,
  body = parts.body ?? "",
): Promise<Request> {
  return new Request(`http://127.0.0.1:9${parts.url}`, {
    method: parts.method,
    headers: parts.headers,
    body: parts.body ? JSON.stringify({ a: 1 }) : undefined,
  });
}

describe("readSignedBody", () => {
  it("принимает валидный подписанный запрос", async () => {
    const parts = makeSignedRequest({ method: "GET", path: "/api/imports" });
    const result = await readSignedBody(new Request(`http://127.0.0.1:9${parts.url}`, { headers: parts.headers }));
    expect(result.ok).toBe(true);
    if (result.ok) expect(typeof result.body).toBe("string");
  });

  it("принимает подпись тела не-JSON до JSON.parse (400/401 лежит на вызывающих)", async () => {
    const parts = makeSignedRequest({ method: "POST", path: "/api/imports", body: "{not json" });
    const result = await readSignedBody(
      new Request("http://127.0.0.1:9/api/imports", {
        method: "POST",
        headers: parts.headers,
        body: "{not json",
      }),
    );
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.body).toBe("{not json");
  });

  it("отклоняет неверную подпись (401)", async () => {
    const parts = makeSignedRequest({ path: "/api/imports" });
    const request = new Request("http://127.0.0.1:9/api/imports", { headers: parts.headers });
    request.headers.set(INTERNAL_SIGNATURE_HEADER, "0".repeat(64));
    const result = await readSignedBody(request);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(401);
  });

  it("отклоняет подпись на чужой путь (401)", async () => {
    const parts = makeSignedRequest({ path: "/api/imports" });
    // Подписали другой путь — хеш тела и путь расходятся с реальными параметрами.
    const wrong = forgeSignature(`${parts.headers[INTERNAL_TIMESTAMP_HEADER]}.GET./api/other..e3b0c442`, "vitest-internal-secret-0123456789abcdef");
    const request = new Request("http://127.0.0.1:9/api/imports", { headers: { ...parts.headers, [INTERNAL_SIGNATURE_HEADER]: wrong } });
    const result = await readSignedBody(request);
    expect(result.ok).toBe(false);
  });

  it("отклоняет подпись на чужой метод (401)", async () => {
    const parts = makeSignedRequest({ method: "GET", path: "/api/imports" });
    const bodyHash = createHash("sha256").update("").digest("hex");
    const ts = parts.headers[INTERNAL_TIMESTAMP_HEADER] as string;
    const wrong = forgeSignature(`${ts}.POST./api/imports..${bodyHash}`, "vitest-internal-secret-0123456789abcdef");
    const request = new Request("http://127.0.0.1:9/api/imports", {
      method: "POST",
      headers: { ...parts.headers, [INTERNAL_SIGNATURE_HEADER]: wrong },
    });
    const result = await readSignedBody(request);
    expect(result.ok).toBe(false);
  });

  it("разрешает timestamp на +60 с и отклоняет +61 с", async () => {
    const future = makeSignedRequest({ path: "/api/imports", timestampDeltaSeconds: 60 });
    const request = new Request("http://127.0.0.1:9/api/imports", { headers: future.headers });
    expect((await readSignedBody(request)).ok).toBe(true);

    const tooFar = makeSignedRequest({ path: "/api/imports", timestampDeltaSeconds: 61 });
    const request2 = new Request("http://127.0.0.1:9/api/imports", { headers: tooFar.headers });
    expect((await readSignedBody(request2)).ok).toBe(false);
  });

  it("разрешает timestamp на -60 с и отклоняет -61 с", async () => {
    const past = makeSignedRequest({ path: "/api/imports", timestampDeltaSeconds: -60 });
    const request = new Request("http://127.0.0.1:9/api/imports", { headers: past.headers });
    expect((await readSignedBody(request)).ok).toBe(true);

    const tooOld = makeSignedRequest({ path: "/api/imports", timestampDeltaSeconds: -61 });
    const request2 = new Request("http://127.0.0.1:9/api/imports", { headers: tooOld.headers });
    expect((await readSignedBody(request2)).ok).toBe(false);
  });

  it("отклоняет подпись длиной != 64 hex", async () => {
    const parts = makeSignedRequest({ path: "/api/imports" });
    const request = new Request("http://127.0.0.1:9/api/imports", {
      headers: { ...parts.headers, [INTERNAL_SIGNATURE_HEADER]: "a".repeat(63) },
    });
    expect((await readSignedBody(request)).ok).toBe(false);
  });

  it("тело ровно 64 КБ — ok; 64 КБ + 1 — 413", async () => {
    const chunk = "x".repeat(4096);
    const body = chunk.repeat(Math.ceil(MAX_SIGNED_BODY_BYTES / 4096)).slice(0, MAX_SIGNED_BODY_BYTES);
    expect(Buffer.byteLength(body, "utf8")).toBe(MAX_SIGNED_BODY_BYTES);

    const parts = makeSignedRequest({ method: "POST", path: "/api/imports", body });
    const request = new Request("http://127.0.0.1:9/api/imports", {
      method: "POST",
      headers: parts.headers,
      body,
    });
    const okResult = await readSignedBody(request);
    expect(okResult.ok).toBe(true);
    if (okResult.ok) expect(okResult.body.length).toBe(MAX_SIGNED_BODY_BYTES);

    const oversized = body + "y";
    const parts2 = makeSignedRequest({ method: "POST", path: "/api/imports", body: oversized });
    const request2 = new Request("http://127.0.0.1:9/api/imports", {
      method: "POST",
      headers: parts2.headers,
      body: oversized,
    });
    const bad = await readSignedBody(request2);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.response.status).toBe(413);
  });

  it("отклоняет отсутствующие timestamp/signature (401)", async () => {
    const base = new Request("http://127.0.0.1:9/api/imports", {
      method: "GET",
      headers: {},
    });
    expect((await readSignedBody(base)).ok).toBe(false);
    expect((await readSignedBody(base)).ok).toBe(false);
  });

  it("отклоняет не-числовой timestamp (401)", async () => {
    const request = new Request("http://127.0.0.1:9/api/imports", {
      headers: {
        [INTERNAL_TIMESTAMP_HEADER]: "abc",
        [INTERNAL_SIGNATURE_HEADER]: forgeSignature(`${Date.now()}.GET./api/imports..e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`, process.env.INTERNAL_API_SECRET as string),
      },
    });
    expect((await readSignedBody(request)).ok).toBe(false);
  });

  it("отклоняет timestamp +90 с", async () => {
    const future = makeSignedRequest({ path: "/api/imports", timestampDeltaSeconds: 90 });
    const request = new Request("http://127.0.0.1:9/api/imports", { headers: future.headers });
    expect((await readSignedBody(request)).ok).toBe(false);
  });

  it("отклоняет timestamp длиннее 12 цифр (401)", async () => {
    const request = new Request("http://127.0.0.1:9/api/imports", {
      headers: {
        [INTERNAL_TIMESTAMP_HEADER]: "1234567890123",
        [INTERNAL_SIGNATURE_HEADER]: forgeSignature(`1234567890123.GET./api/imports..e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`, process.env.INTERNAL_API_SECRET as string),
      },
    });
    expect((await readSignedBody(request)).ok).toBe(false);
  });

  it("возвращает 503, если секрет короче 32 символов", async () => {
    const envMutable = env as unknown as { INTERNAL_API_SECRET: string };
    const originalSecret = envMutable.INTERNAL_API_SECRET;
    envMutable.INTERNAL_API_SECRET = "short";

    const ts = Math.floor(Date.now() / 1000).toString();
    const request = new Request("http://127.0.0.1:9/api/imports", {
      headers: {
        [INTERNAL_TIMESTAMP_HEADER]: ts,
        [INTERNAL_SIGNATURE_HEADER]: forgeSignature(
          `${ts}.GET./api/imports..e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855`,
          "short",
        ),
      },
    });
    const result = await readSignedBody(request);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(503);
    envMutable.INTERNAL_API_SECRET = originalSecret;
  });

  it("declared Content-Length > 64 КБ → 413 до чтения тела", async () => {
    const parts = makeSignedRequest({ method: "POST", path: "/api/imports", body: "{}" });
    const request = new Request("http://127.0.0.1:9/api/imports", {
      method: "POST",
      headers: { ...parts.headers, "content-length": String(MAX_SIGNED_BODY_BYTES + 1) },
      body: "{}",
    });
    const result = await readSignedBody(request);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(413);
  });

  it("тело уже прочитано (used body) → 400 INVALID_BODY", async () => {
    const parts = makeSignedRequest({ method: "POST", path: "/api/imports", body: "{}" });
    const request = new Request("http://127.0.0.1:9/api/imports", {
      method: "POST",
      headers: parts.headers,
      body: "{}",
    });
    await request.text();
    const result = await readSignedBody(request);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.response.status).toBe(400);
  });
});
