import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { importerRequest, longImporterTimeoutMs } from "@/lib/importer-client";
import {
  importerErrorResponse,
  proxyError,
  readProxyJsonBody,
} from "@/app/api/importer/_shared";

/**
 * POST /api/products/[id]/toybytoy — взять описание из статьи toybytoy.
 *
 * Сайт просит importer'а разобрать статью по ссылке и записывает текст в
 * описание карточки. Имя, бренд, характеристики и EN-оригинал не трогаем:
 * это не перевод источника, а авторский текст. Ошибка разбора не меняет
 * карточку — админ получает сообщение импортёра.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Лимит описания в админке — 2000 символов. */
const MAX_DESCRIPTION_LENGTH = 2000;

interface ToybytoyResponse {
  title?: string;
  description?: string;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const { id } = await params;
  const productId = Number(id);
  if (!/^\d+$/.test(id) || !Number.isSafeInteger(productId) || productId <= 0) {
    return proxyError(
      400,
      "VALIDATION_ERROR",
      "id товара должен быть положительным целым числом",
    );
  }

  const product = await db.product.findUnique({ where: { id: productId } });
  if (!product) {
    return proxyError(404, "NOT_FOUND", "Товар не найден");
  }

  const parsedBody = await readProxyJsonBody(request);
  if (!parsedBody.ok) return parsedBody.response;

  const body = parsedBody.body;
  const url =
    typeof body === "object" && body !== null && !Array.isArray(body)
      ? (body as { url?: unknown }).url
      : undefined;
  if (typeof url !== "string" || url.trim() === "") {
    return proxyError(400, "VALIDATION_ERROR", "Нужна ссылка на статью toybytoy");
  }

  try {
    const response = await importerRequest<ToybytoyResponse>(
      "POST",
      "/api/toybytoy",
      { url: url.trim() },
      // Запрос к внешнему сайту отвечает дольше 5 с — нужен длинный таймаут.
      { timeoutMs: longImporterTimeoutMs() },
    );

    const description = (response.body.description ?? "").trim();
    if (!description) {
      return proxyError(502, "TOYBYTOY_EMPTY", "Статья toybytoy не содержит текста");
    }
    if (description.length > MAX_DESCRIPTION_LENGTH) {
      return proxyError(
        502,
        "TOYBYTOY_TOO_LONG",
        "Текст статьи длиннее 2000 символов",
      );
    }

    await db.product.update({
      where: { id: productId },
      data: { description },
    });

    return NextResponse.json(
      { ok: true, title: response.body.title ?? "" },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    return importerErrorResponse(error);
  }
}
