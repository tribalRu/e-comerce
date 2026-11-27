import { NextResponse, type NextRequest } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { importerRequest, longImporterTimeoutMs } from "@/lib/importer-client";
import { importerErrorResponse, proxyError } from "../../../_shared";

/**
 * POST /api/importer/candidates/[id]/choose — принять кандидата: скачать
 * полный размер и добавить фото в галерею товара.
 * POST /api/importer/candidates/[id]/reject — отклонить кандидата.
 *
 * Доступ только с админской cookie; Origin проверяется прокси importer'а
 * (CSRF), запрос подписывается HMAC.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const ALLOWED_ACTIONS = new Set(["choose", "reject"]);

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; action: string }> },
): Promise<NextResponse> {
  if (!isAdminRequest(request)) {
    return proxyError(401, "UNAUTHORIZED", "Требуется авторизация администратора");
  }

  const { id, action } = await params;
  if (!/^\d+$/.test(id)) {
    return proxyError(400, "VALIDATION_ERROR", "id кандидата должен быть положительным целым числом");
  }
  if (!ALLOWED_ACTIONS.has(action)) {
    return proxyError(404, "NOT_FOUND", "Неизвестное действие");
  }

  // CSRF: запросы админки ходят только с того же origin (см. /api/admin/*)
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");
  if (origin && host && new URL(origin).host !== host) {
    return proxyError(403, "FORBIDDEN", "Запрос отклонён: неверный Origin");
  }

  try {
    const response = await importerRequest(
      "POST",
      `/api/candidates/${id}/${action}`,
      {},
      // Приём кандидата скачивает полноразмерное фото и конвертирует его —
      // это дольше общего таймаута прокси; отклонение кандидата быстрое.
      action === "choose" ? { timeoutMs: longImporterTimeoutMs() } : undefined,
    );

    return NextResponse.json(response.body, {
      status: response.status,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return importerErrorResponse(error);
  }
}
