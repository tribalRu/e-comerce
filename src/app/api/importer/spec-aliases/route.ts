import { NextResponse, type NextRequest } from "next/server";
import { isAdminRequest, isSameOrigin } from "@/lib/admin-auth";
import { importerRequest } from "@/lib/importer-client";
import {
  importerErrorResponse,
  proxyError,
  readProxyJsonBody,
} from "../_shared";

/**
 * GET /api/importer/spec-aliases — список ручных EN→RU алиасов характеристик.
 * POST /api/importer/spec-aliases — создание алиаса.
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
    const response = await importerRequest("GET", "/api/spec-aliases");

    return NextResponse.json(response.body, {
      status: response.status,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return importerErrorResponse(error);
  }
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  // CSRF: запросы админки ходят только с того же origin
  if (!isSameOrigin(request)) {
    return proxyError(403, "FORBIDDEN", "Запрос отклонён: неверный Origin");
  }
  if (!isAdminRequest(request)) {
    return proxyError(401, "UNAUTHORIZED", "Требуется авторизация администратора");
  }

  const body = await readProxyJsonBody(request);
  if (!body.ok) return body.response;

  try {
    const response = await importerRequest("POST", "/api/spec-aliases", body.body);

    return NextResponse.json(response.body, {
      status: response.status,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return importerErrorResponse(error);
  }
}
