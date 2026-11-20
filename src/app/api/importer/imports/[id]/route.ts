import { NextResponse, type NextRequest } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { importerRequest } from "@/lib/importer-client";
import { importerErrorResponse, proxyError } from "../../_shared";

/**
 * GET /api/importer/imports/[id] — статус импорта (прокси importer).
 * Доступ только с админской cookie; запрос к importer подписывается HMAC.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  if (!isAdminRequest(request)) {
    return proxyError(401, "UNAUTHORIZED", "Требуется авторизация администратора");
  }

  const { id } = await params;
  if (!/^\d+$/.test(id)) {
    return proxyError(400, "VALIDATION_ERROR", "id импорта должен быть положительным целым числом");
  }

  try {
    const response = await importerRequest("GET", `/api/imports/${id}`);

    return NextResponse.json(response.body, {
      status: response.status,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return importerErrorResponse(error);
  }
}
