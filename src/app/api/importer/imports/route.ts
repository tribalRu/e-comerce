import { NextResponse, type NextRequest } from "next/server";
import { isAdminRequest, requireAdmin } from "@/lib/admin-auth";
import { importerRequest } from "@/lib/importer-client";
import {
  importerErrorResponse,
  proxyError,
  readProxyJsonBody,
} from "../_shared";

/**
 * GET /api/importer/imports?limit=N — список импортов (прокси importer).
 * POST /api/importer/imports — создать импорт по URL.
 *
 * Браузер не обращается к importer напрямую: доступ проверяется здесь
 * (cookie km_admin; для POST ещё Origin), запрос к importer подписывается
 * HMAC. Тело — не больше 16 КБ; заголовки браузера не пересылаются.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!isAdminRequest(request)) {
    return proxyError(401, "UNAUTHORIZED", "Требуется авторизация администратора");
  }

  try {
    const response = await importerRequest(
      "GET",
      `/api/imports${request.nextUrl.search}`,
    );

    return NextResponse.json(response.body, {
      status: response.status,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return importerErrorResponse(error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const body = await readProxyJsonBody(request);
  if (!body.ok) return body.response;

  try {
    const response = await importerRequest("POST", "/api/imports", body.body);

    return NextResponse.json(response.body, {
      status: response.status,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return importerErrorResponse(error);
  }
}

/**
 * DELETE /api/importer/imports — ручной ретеншн (кнопка «Очистить историю»).
 * Импортёр удаляет завершённые/проваленные импорты сверх лимита хранения и
 * старые сырые ответы скраперов; увидит результат только админ.
 */
export async function DELETE(request: NextRequest): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const response = await importerRequest("DELETE", "/api/imports");

    return NextResponse.json(response.body, {
      status: response.status,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return importerErrorResponse(error);
  }
}
