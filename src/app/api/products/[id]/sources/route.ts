// POST /api/products/[id]/sources — добавить ссылку на источник карточки.
//
// Ссылка сохраняется как ввёл админ (обрезанная): нормализацию (трекинг-
// параметры, Amazon /dp/<ASIN>) делает импортёр при сборе. Ссылка импорта
// (Product.sourceUrl) — read-only строка в том же списке, она создаётся
// лениво и удалить её нельзя.

import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { proxyError, readProxyJsonBody } from "@/app/api/importer/_shared";
import { isUniqueViolation } from "@/app/api/internal/catalog/_shared";
import { detectProductSource } from "@/lib/product-sources";
import {
  ensureImportSourceRow,
  isImportSourceRow,
  toProductSourceInfo,
} from "@/lib/product-source-rows";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Максимум ссылок, добавленных админом (системные строки не в счёт). */
const MAX_SOURCES = 8;
/** Максимальная длина ссылки. */
const MAX_URL_LENGTH = 2048;

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  try {
    const { id } = await params;
    const productId = Number(id);
    if (!/^\d+$/.test(id) || !Number.isSafeInteger(productId) || productId <= 0) {
      return proxyError(
        400,
        "VALIDATION_ERROR",
        "id товара должен быть положительным целым числом",
      );
    }

    const product = await db.product.findUnique({
      where: { id: productId },
      select: { id: true, sourceUrl: true },
    });
    if (!product) {
      return proxyError(404, "NOT_FOUND", "Товар не найден");
    }

    const parsedBody = await readProxyJsonBody(request);
    if (!parsedBody.ok) return parsedBody.response;

    const body = parsedBody.body;
    const rawUrl =
      typeof body === "object" && body !== null && !Array.isArray(body)
        ? (body as { url?: unknown }).url
        : undefined;
    if (typeof rawUrl !== "string" || rawUrl.trim() === "") {
      return proxyError(400, "VALIDATION_ERROR", "Нужна ссылка на источник");
    }

    const url = rawUrl.trim();
    if (url.length > MAX_URL_LENGTH) {
      return proxyError(400, "VALIDATION_ERROR", "Ссылка слишком длинная");
    }

    const source = detectProductSource(url);
    if (!source) {
      return proxyError(400, "VALIDATION_ERROR", "Источник не поддерживается");
    }

    // Ссылка импорта — часть списка источников, но она read-only.
    await ensureImportSourceRow(productId);

    // Лимит — по ссылкам, добавленным админом: системные строки (ссылка
    // импорта и вариант перевода) в лимит не входят (у товара бывает 8 своих
    // ссылок + системные строки).
    const rows = await db.productSource.findMany({
      where: { productId },
      select: { source: true, url: true },
    });
    const adminLinks = rows.filter(
      (row) => !isImportSourceRow(row, product) && row.source !== "translation",
    );
    if (adminLinks.length >= MAX_SOURCES) {
      return proxyError(
        400,
        "VALIDATION_ERROR",
        `Максимум ${MAX_SOURCES} ссылок`,
      );
    }

    const existing = await db.productSource.findUnique({
      where: { productId_source_url: { productId, source, url } },
      select: { id: true },
    });
    if (existing) {
      return proxyError(409, "DUPLICATE_SOURCE", "Ссылка уже добавлена");
    }

    try {
      const row = await db.productSource.create({
        data: { productId, source, url, status: "pending" },
      });
      return NextResponse.json(
        { source: toProductSourceInfo(row) },
        { status: 201, headers: { "cache-control": "no-store" } },
      );
    } catch (error) {
      // Гонка: параллельный запрос добавил ту же ссылку — уникальный ключ БД.
      if (isUniqueViolation(error)) {
        return proxyError(409, "DUPLICATE_SOURCE", "Ссылка уже добавлена");
      }
      throw error;
    }
  } catch (error) {
    console.error("POST /api/products/[id]/sources:", error);
    return proxyError(500, "INTERNAL_ERROR", "Внутренняя ошибка сервера");
  }
}
