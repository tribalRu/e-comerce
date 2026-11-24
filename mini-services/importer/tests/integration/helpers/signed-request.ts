import { createHash, createHmac } from "node:crypto";

/**
 * Подпись запросов к API importer — формула importer (src/lib/internal-auth.ts):
 *
 *   payload   = `${timestamp}.${METHOD}.${pathname}${search}.${sha256hex(body)}`
 *   signature = HMAC-SHA256(INTERNAL_API_SECRET, payload)
 *
 * (GET — подписывается вместе с query, пустое тело → sha256 пустой строки.)
 */
export function signInternal(
  method: string,
  url: URL,
  body: string,
): { "x-internal-timestamp": string; "x-internal-signature": string } {
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const bodyHash = createHash("sha256").update(body).digest("hex");
  const payload = `${timestamp}.${method.toUpperCase()}.${url.pathname}${url.search}.${bodyHash}`;
  const signature = createHmac("sha256", process.env.INTERNAL_API_SECRET!).update(payload).digest("hex");
  return { "x-internal-timestamp": timestamp, "x-internal-signature": signature };
}

/** Подписанный Request для обработчиков маршрутов API importer. */
export function signedRequest(method: string, path: string, body?: unknown): Request {
  const url = new URL(path, "http://127.0.0.1:4000");
  const raw = body === undefined ? "" : JSON.stringify(body);
  const headers = new Headers({
    "content-type": "application/json",
    ...signInternal(method, url, raw),
  });
  return new Request(url, { method, headers, body: method === "GET" ? undefined : raw });
}
