import { NextResponse, type NextRequest } from "next/server";
import { isAdminRequest, isSameOrigin } from "@/lib/admin-auth";
import { importerRequest } from "@/lib/importer-client";
import { importerErrorResponse, proxyError, readProxyJsonBody } from "../../_shared";

/**
 * PUT /api/importer/spec-aliases/[id] — изменение ручного EN→RU алиаса.
 * DELETE /api/importer/spec-aliases/[id] — удаление алиаса (204 без тела).
 *
 * Доступ только с админской cookie; Origin проверяется как CSRF-защита.
 * Запрос к importer подписывается HMAC.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** id алиаса — положительное целое число (та же проверка, что в importer'е). */
function isAliasId(id: string): boolean {
  if (!/^\d+$/.test(id)) return false;
  const aliasId = Number(id);
  return Number.isSafeInteger(aliasId) && aliasId > 0;
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  if (!isSameOrigin(request)) {
    return proxyError(403, "FORBIDDEN", "Запрос отклонён: неверный Origin");
  }
  if (!isAdminRequest(request)) {
    return proxyError(401, "UNAUTHORIZED", "Требуется авторизация администратора");
  }

  const { id } = await params;
  if (!isAliasId(id)) {
    return proxyError(400, "VALIDATION_ERROR", "id алиаса должен быть положительным целым числом");
  }

  const body = await readProxyJsonBody(request);
  if (!body.ok) return body.response;

  try {
    const response = await importerRequest("PUT", `/api/spec-aliases/${id}`, body.body);

    return NextResponse.json(response.body, {
      status: response.status,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return importerErrorResponse(error);
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  if (!isSameOrigin(request)) {
    return proxyError(403, "FORBIDDEN", "Запрос отклонён: неверный Origin");
  }
  if (!isAdminRequest(request)) {
    return proxyError(401, "UNAUTHORIZED", "Требуется авторизация администратора");
  }

  const { id } = await params;
  if (!isAliasId(id)) {
    return proxyError(400, "VALIDATION_ERROR", "id алиаса должен быть положительным целым числом");
  }

  try {
    await importerRequest("DELETE", `/api/spec-aliases/${id}`);

    // 204 не может нести тело — NextResponse.json(null, { status: 204 }) бросает
    return new NextResponse(null, {
      status: 204,
      headers: { "cache-control": "no-store" },
    });
  } catch (error) {
    return importerErrorResponse(error);
  }
}
