import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { env } from "./env";

/**
 * HMAC-подпись запросов к API importer.
 *
 * Importer больше не проверяет админскую cookie: браузер ходит только на
 * роуты сайта `/api/importer/*`, а сайт подписывает серверный запрос.
 *
 *   payload = `${timestamp}.${METHOD}.${pathname}${search}.${sha256hex(body)}`
 *   signature = HMAC-SHA256(INTERNAL_API_SECRET, payload)
 *
 * Заголовки: X-Internal-Timestamp (unix секунды) и X-Internal-Signature (hex).
 * Окно — ±60 секунд. Тело читается сырым текстом (до 64 КБ) и проверяется
 * до JSON.parse. GET-запросы подписываются вместе с query-строкой.
 */

export const INTERNAL_TIMESTAMP_HEADER = "x-internal-timestamp";
export const INTERNAL_SIGNATURE_HEADER = "x-internal-signature";

export const MAX_SIGNED_BODY_BYTES = 64 * 1024;
const MAX_CLOCK_SKEW_SECONDS = 60;
const MIN_SECRET_LENGTH = 32;

type ErrorBody = { error: { code: string; message: string } };

export type SignedBodyResult =
  | { ok: true; body: string }
  | { ok: false; response: NextResponse<ErrorBody> };

export async function readSignedBody(request: Request): Promise<SignedBodyResult> {
  const secret = env.INTERNAL_API_SECRET;
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    return {
      ok: false,
      response: jsonError(
        503,
        "INTERNAL_API_UNAVAILABLE",
        "Внутренний API временно недоступен",
      ),
    };
  }

  const timestampHeader = request.headers.get(INTERNAL_TIMESTAMP_HEADER);
  const signatureHeader = request.headers.get(INTERNAL_SIGNATURE_HEADER);

  if (!timestampHeader || !signatureHeader) {
    return { ok: false, response: unauthorized() };
  }

  if (!/^\d{1,12}$/.test(timestampHeader)) {
    return { ok: false, response: unauthorized() };
  }

  const timestamp = Number(timestampHeader);
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(timestamp) || Math.abs(now - timestamp) > MAX_CLOCK_SKEW_SECONDS) {
    return { ok: false, response: unauthorized() };
  }

  if (!/^[a-f0-9]{64}$/i.test(signatureHeader)) {
    return { ok: false, response: unauthorized() };
  }

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_SIGNED_BODY_BYTES) {
    return {
      ok: false,
      response: jsonError(413, "PAYLOAD_TOO_LARGE", "Тело запроса слишком большое"),
    };
  }

  let bytes: Buffer;
  try {
    bytes = Buffer.from(await request.arrayBuffer());
  } catch {
    return {
      ok: false,
      response: jsonError(400, "INVALID_BODY", "Не удалось прочитать тело запроса"),
    };
  }

  if (bytes.byteLength > MAX_SIGNED_BODY_BYTES) {
    return {
      ok: false,
      response: jsonError(413, "PAYLOAD_TOO_LARGE", "Тело запроса слишком большое"),
    };
  }

  const url = new URL(request.url);
  const bodyHash = createHash("sha256").update(bytes).digest("hex");
  const payload = `${timestampHeader}.${request.method.toUpperCase()}.${url.pathname}${url.search}.${bodyHash}`;
  const expected = createHmac("sha256", secret).update(payload).digest();
  const provided = Buffer.from(signatureHeader, "hex");

  if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
    return { ok: false, response: unauthorized() };
  }

  return { ok: true, body: bytes.toString("utf8") };
}

function unauthorized(): NextResponse<ErrorBody> {
  return jsonError(401, "UNAUTHORIZED", "Неверная подпись запроса");
}

export function jsonError(
  status: number,
  code: string,
  message: string,
): NextResponse<ErrorBody> {
  return NextResponse.json<ErrorBody>(
    { error: { code, message } },
    { status, headers: { "cache-control": "no-store" } },
  );
}
