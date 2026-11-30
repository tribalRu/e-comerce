// DELETE /api/products/[id]/sources/[sourceId] — убрать ссылку на источник.
//
// Системные строки удалить нельзя: ссылка импорта (Product.sourceUrl) нужна
// для refresh и обновления карточки, вариант перевода — системный.
// Строка ищется по id И productId — ссылка чужого товара для админа
// не существует (404).

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { proxyError } from "@/app/api/importer/_shared";
import { isSystemSourceRow } from "@/lib/product-source-rows";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; sourceId: string }> },
): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const { id, sourceId } = await params;
    const productId = Number(id);
    if (!/^\d+$/.test(id) || !Number.isSafeInteger(productId) || productId <= 0) {
      return proxyError(
        400,
        "VALIDATION_ERROR",
        "id товара должен быть положительным целым числом",
      );
    }

    const sourceIdNumber = Number(sourceId);
    if (
      !/^\d+$/.test(sourceId) ||
      !Number.isSafeInteger(sourceIdNumber) ||
      sourceIdNumber <= 0
    ) {
      return proxyError(
        400,
        "VALIDATION_ERROR",
        "id источника должен быть положительным целым числом",
      );
    }

    const product = await db.product.findUnique({
      where: { id: productId },
      select: { id: true, sourceUrl: true },
    });
    if (!product) {
      return proxyError(404, "NOT_FOUND", "Товар не найден");
    }

    const row = await db.productSource.findFirst({
      where: { id: sourceIdNumber, productId },
    });
    if (!row) {
      return proxyError(404, "NOT_FOUND", "Ссылка на источник не найдена");
    }

    if (isSystemSourceRow(row, product)) {
      return proxyError(
        400,
        "FORBIDDEN_SOURCE",
        "Системный источник удалить нельзя",
      );
    }

    await db.productSource.delete({ where: { id: row.id } });

    return NextResponse.json(
      { ok: true },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("DELETE /api/products/[id]/sources/[sourceId]:", error);
    return proxyError(500, "INTERNAL_ERROR", "Внутренняя ошибка сервера");
  }
}
