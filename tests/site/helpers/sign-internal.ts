import { createHash, createHmac } from "node:crypto";

/**
 * Подпись запросов к внутреннему API каталога (формула сайта,
 * см. src/lib/internal-auth.ts):
 *
 *   payload   = `${timestamp}.${METHOD}.${pathname}${search}.${sha256hex(body)}`
 *   signature = HMAC-SHA256(INTERNAL_API_SECRET, payload)
 *
 * Заголовки: x-internal-timestamp (unix сек.), x-internal-signature (hex).
 */
export function signInternal(
  method: "GET" | "POST" | "PATCH",
  path: string,
  body?: unknown,
): { "x-internal-timestamp": string; "x-internal-signature": string } {
  const base = "http://127.0.0.1:3000";
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const bodyString = body === undefined ? "" : JSON.stringify(body);
  const bodyHash = createHash("sha256").update(bodyString).digest("hex");
  const url = new URL(path, base);
  const payload = `${timestamp}.${method}.${url.pathname}${url.search}.${bodyHash}`;
  const signature = createHmac("sha256", process.env.INTERNAL_API_SECRET!)
    .update(payload)
    .digest("hex");
  return { "x-internal-timestamp": timestamp, "x-internal-signature": signature };
}
