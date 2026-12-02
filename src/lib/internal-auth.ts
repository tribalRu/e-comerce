import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { isPublicEdgeRequest } from "@/lib/access-control";

/**
 * HMAC-подпись внутреннего API каталога.
 *
 * Сайт и importer — разные процессы и разные БД. importer пишет в каталог
 * только через эти эндпоинты. Подпись покрывает метод, путь с query-строкой
 * и тело запроса:
 *
 *   sha256hex(body)
 *   HMAC-SHA256(secret, `${timestamp}.${METHOD}.${pathname}${search}.${sha256hex(body)}`)
 *
 * Формула совпадает с подписью запросов сайта к API importer
 * (src/lib/importer-client.ts → mini-services/importer/src/lib/internal-auth.ts):
 * query-строка покрыта подписью, поэтому её нельзя подменить после подписания.
 *
 * Заголовки: X-Internal-Timestamp (unix секунды) и X-Internal-Signature (hex).
 * Окно — ±60 секунд. Тело читается один раз как сырые байты, максимум 1 МиБ,
 * и только после проверки подписи разбирается JSON.
 */

export const INTERNAL_TIMESTAMP_HEADER = "x-internal-timestamp";
export const INTERNAL_SIGNATURE_HEADER = "x-internal-signature";

export const MAX_INTERNAL_BODY_BYTES = 1024 * 1024;
const MAX_CLOCK_SKEW_SECONDS = 60;
const MIN_SECRET_LENGTH = 32;

type ErrorBody = { error: { code: string; message: string } };

export function internalError(
  status: number,
  code: string,
  message: string,
): NextResponse<ErrorBody> {
  return NextResponse.json(
    { error: { code, message } },
    { status, headers: { "cache-control": "no-store" } },
  );
}

export type InternalBodyResult =
  | { ok: true; body: string }
  | { ok: false; response: NextResponse<ErrorBody> };

/**
 * Проверяет подпись и возвращает сырое тело. Вызывать первой строкой роута:
 * до JSON.parse и zod. Секрет и подпись никогда не логируются.
 */
export async function readInternalBody(
  request: Request,
): Promise<InternalBodyResult> {
  // На публичном периметре внутреннего API нет — 404 (снаружи о нём не знают).
  if (isPublicEdgeRequest(request)) {
    return {
      ok: false,
      response: internalError(404, "NOT_FOUND", "Не найдено"),
    };
  }

  const secret = process.env.INTERNAL_API_SECRET;
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    return {
      ok: false,
      response: internalError(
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
  if (Number.isFinite(declaredLength) && declaredLength > MAX_INTERNAL_BODY_BYTES) {
    return {
      ok: false,
      response: internalError(413, "PAYLOAD_TOO_LARGE", "Тело запроса слишком большое"),
    };
  }

  let bytes: Buffer;
  try {
    bytes = Buffer.from(await request.arrayBuffer());
  } catch {
    return {
      ok: false,
      response: internalError(400, "INVALID_BODY", "Не удалось прочитать тело запроса"),
    };
  }

  if (bytes.byteLength > MAX_INTERNAL_BODY_BYTES) {
    return {
      ok: false,
      response: internalError(413, "PAYLOAD_TOO_LARGE", "Тело запроса слишком большое"),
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
  return internalError(401, "UNAUTHORIZED", "Неверная подпись запроса");
}
