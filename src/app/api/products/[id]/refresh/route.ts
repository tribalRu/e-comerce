import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { importerRequest } from "@/lib/importer-client";
import { importerErrorResponse, proxyError } from "@/app/api/importer/_shared";

/**
 * POST /api/products/[id]/refresh — обновить данные импортированного товара.
 *
 * Требуется sourceUrl (товар создан импортом) без фрагмента «#». Дальше запрос
 * уходит в importer, который ставит refresh в очередь.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const { id } = await params;
  const productId = /^\d+$/.test(id) ? Number.parseInt(id, 10) : Number.NaN;
  if (!Number.isInteger(productId) || productId < 1) {
    return proxyError(404, "NOT_FOUND", "Товар не найден");
  }

  const product = await db.product.findUnique({
    where: { id: productId },
    select: { sourceUrl: true },
  });
  if (!product) {
    return proxyError(404, "NOT_FOUND", "Товар не найден");
  }

  if (!product.sourceUrl || product.sourceUrl.trim() === "") {
    return proxyError(
      400,
      "NOT_IMPORTED",
      "Товар создан не через импорт — обновление недоступно",
    );
  }

  if (product.sourceUrl.includes("#")) {
    return proxyError(400, "INVALID_SOURCE_URL", "sourceUrl содержит недопустимый фрагмент #");
  }

  try {
    const response = await importerRequest("POST", "/api/refresh", {
      productId,
      sourceUrl: product.sourceUrl,
    });

    const body = response.body as { importId?: unknown } | null;

    return NextResponse.json(
      { importId: body?.importId ?? null },
      { status: response.status, headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return importerErrorResponse(error);
  }
}
