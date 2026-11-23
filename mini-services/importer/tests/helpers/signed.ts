import { createHash, createHmac } from "node:crypto";
import { env } from "../../src/lib/env";

export interface SignedOptions {
  method?: string;
  path?: string;
  query?: Record<string, string>;
  body?: string;
  timestampDeltaSeconds?: number;
}

export interface SignedRequestParts {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

/**
 * Подписанный запрос к API importer, как отправляет его сайт:
 * заголовки `X-Internal-Timestamp` и `X-Internal-Signature`
 * (HMAC-SHA256 над `${ts}.${METHOD}.${path}${search}.${sha256(body)}`).
 */
export function makeSignedRequest(options: SignedOptions = {}): SignedRequestParts {
  const method = options.method ?? "GET";
  const body = options.body ?? "";
  const search = new URLSearchParams(options.query ?? {}).toString();
  const path = options.path ?? "/api/x";
  const url = search ? `${path}?${search}` : path;
  const timestamp = String(Math.floor(Date.now() / 1000) + (options.timestampDeltaSeconds ?? 0));
  const bodyHash = createHash("sha256").update(body).digest("hex");
  const payload = `${timestamp}.${method.toUpperCase()}.${path}${search ? `?${search}` : ""}.${bodyHash}`;
  const signature = createHmac("sha256", env.INTERNAL_API_SECRET).update(payload).digest("hex");

  return {
    url,
    method,
    body,
    headers: {
      "x-internal-timestamp": timestamp,
      "x-internal-signature": signature,
      ...(body ? { "content-type": "application/json" } : {}),
    },
  };
}

export function signedBody(): RequestInit {
  const parts = makeSignedRequest({ method: "POST", path: "/api/test", body: "{}" });
  return { method: parts.method, headers: parts.headers, body: parts.body };
}export function testSecret(): string {
  return env.INTERNAL_API_SECRET;
}

export function forgeSignature(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("hex");
}
