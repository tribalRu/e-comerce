import { NextResponse } from "next/server";
import {
  ImporterHttpError,
  ImporterUnavailableError,
} from "@/lib/importer-client";

/** Тело запроса к прокси не должно быть больше 16 КБ. */
export const MAX_PROXY_BODY_BYTES = 16 * 1024;

export type ProxyBodyResult =
  | { ok: true; body: unknown }
  | { ok: false; response: NextResponse };

export async function readProxyJsonBody(
  request: Request,
): Promise<ProxyBodyResult> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_PROXY_BODY_BYTES) {
    return { ok: false, response: proxyError(413, "PAYLOAD_TOO_LARGE", "Тело запроса слишком большое") };
  }

  const text = await request.text().catch(() => null);
  if (text === null) {
    return { ok: false, response: proxyError(400, "INVALID_BODY", "Не удалось прочитать тело запроса") };
  }

  if (Buffer.byteLength(text, "utf8") > MAX_PROXY_BODY_BYTES) {
    return { ok: false, response: proxyError(413, "PAYLOAD_TOO_LARGE", "Тело запроса слишком большое") };
  }

  if (text.trim() === "") {
    return { ok: false, response: proxyError(400, "INVALID_BODY", "Тело запроса обязательно") };
  }

  try {
    return { ok: true, body: JSON.parse(text) };
  } catch {
    return { ok: false, response: proxyError(400, "INVALID_BODY", "Тело запроса должно быть корректным JSON") };
  }
}

/** Единый маппинг ошибок importer: детали и секреты наружу не попадают. */
export function importerErrorResponse(error: unknown): NextResponse {
  if (error instanceof ImporterUnavailableError) {
    return proxyError(503, "IMPORTER_UNAVAILABLE", "Сервис импорта недоступен");
  }

  if (error instanceof ImporterHttpError) {
    if (error.status >= 400 && error.status < 500) {
      return proxyError(error.status, error.code, error.message);
    }

    return proxyError(502, "IMPORTER_BAD_GATEWAY", "Сервис импорта ответил ошибкой");
  }

  return proxyError(502, "IMPORTER_BAD_GATEWAY", "Сервис импорта ответил ошибкой");
}

export function proxyError(
  status: number,
  code: string,
  message: string,
): NextResponse {
  return NextResponse.json(
    { error: { code, message } },
    { status, headers: { "cache-control": "no-store" } },
  );
}
