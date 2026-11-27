import { NextResponse, type NextRequest } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { importerRequest, longImporterTimeoutMs } from "@/lib/importer-client";
import { importerErrorResponse, proxyError, readProxyJsonBody } from "../_shared";

/**
 * POST /api/importer/translate — прокси перевода (этап 9).
 * Доступ только с админской cookie; Origin проверяется, запрос к importer
 * подписывается HMAC. Тело — EN-оригинал из БД сайта.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!isAdminRequest(request)) {
    return proxyError(401, "UNAUTHORIZED", "Требуется авторизация администратора");
  }

  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host && new URL(origin).host !== host) {
    return proxyError(403, "FORBIDDEN", "Запрос отклонён: неверный Origin");
  }

  const body = await readProxyJsonBody(request);
  if (!body.ok) return body.response;

  try {
    // Перевод — LLM-вызов importer'а: таймаут прокси длиннее общего.
    const response = await importerRequest("POST", "/api/translate", body.body, {
      timeoutMs: longImporterTimeoutMs(),
    });
    return NextResponse.json(response.body, {
      status: response.status,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return importerErrorResponse(error);
  }
}
