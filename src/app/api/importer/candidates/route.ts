import { NextResponse, type NextRequest } from "next/server";
import { isAdminRequest } from "@/lib/admin-auth";
import { importerRequest } from "@/lib/importer-client";
import { importerErrorResponse, proxyError } from "../_shared";

/**
 * GET /api/importer/candidates?productId=N — кандидаты картинок товара
 * (этап 9). Доступ только с админской cookie; запрос к importer
 * подписывается HMAC (query покрыт подписью).
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<NextResponse> {
  if (!isAdminRequest(request)) {
    return proxyError(401, "UNAUTHORIZED", "Требуется авторизация администратора");
  }

  const productId = request.nextUrl.searchParams.get("productId");
  if (!/^\d+$/.test(productId ?? "")) {
    return proxyError(400, "VALIDATION_ERROR", "productId — положительное целое число");
  }

  try {
    const response = await importerRequest(
      "GET",
      `/api/candidates?productId=${productId}`,
    );

    return NextResponse.json(response.body, {
      status: response.status,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return importerErrorResponse(error);
  }
}
