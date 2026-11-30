import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/admin-auth";
import { importerRequest, longImporterTimeoutMs } from "@/lib/importer-client";
import { normalizeProductSpecs, normalizeSourceCodes } from "@/components/shop/types";
import { buildSearchTerms } from "@/lib/translit";
import { importerErrorResponse, proxyError } from "@/app/api/importer/_shared";

/**
 * POST /api/products/[id]/translate — перевести карточку товара (этап 9).
 *
 * Сайт читает EN-оригинал (sourceName/sourceDescription/brandOriginal/specs),
 * просит importer перевести (кэшTranslation не тратит LLM-вызовы) и сам
 * применяет результат: name/description/brand → RU, specs → RU-значения,
 * translatedAt + пересборка searchTerms. Товар только для импортированных
 * (есть sourceUrl); оригинал EN не изменяется.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

interface TranslateResponseBody {
  translated: boolean;
  reason?: string;
  nameRu?: string;
  descriptionRu?: string;
  brandRu?: string | null;
  specs?: Record<string, unknown>;
  warnings?: string[];
  provider?: string;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
): Promise<NextResponse> {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const { id } = await params;
  if (!/^\d+$/.test(id)) {
    return proxyError(400, "VALIDATION_ERROR", "id товара должен быть положительным целым числом");
  }
  const productId = Number(id);

  const product = await db.product.findUnique({ where: { id: productId } });
  if (!product) {
    return proxyError(404, "NOT_FOUND", "Товар не найден");
  }
  if (!product.sourceUrl) {
    return proxyError(400, "NOT_IMPORTED", "Товар создан вручную — перевод недоступен");
  }
  if (!product.sourceName || product.sourceName.trim() === "") {
    return proxyError(400, "NO_SOURCE_NAME", "У товара нет оригинального названия из источника");
  }

  try {
    const response = await importerRequest<TranslateResponseBody>(
      "POST",
      "/api/translate",
      {
        name: product.sourceName,
        description: product.sourceDescription ?? "",
        brand: product.brandOriginal ?? product.brand,
        specs: parseSpecsObject(product.specs),
      },
      // Перевод — это LLM-вызов: ждём дольше общего таймаута прокси.
      { timeoutMs: longImporterTimeoutMs() },
    );

    const body = response.body;
    if (!body.translated) {
      return NextResponse.json(body, {
        status: 200,
        headers: { "cache-control": "no-store" },
      });
    }

    // Применяем результат: витринные поля → RU, оригинал EN не трогаем
    const specsValue = normalizeProductSpecs(body.specs ?? {});
    const translatedName = body.nameRu ?? product.name;
    const translatedDescription = body.descriptionRu ?? product.description;
    await db.product.update({
      where: { id: productId },
      data: {
        name: translatedName,
        description: translatedDescription,
        brand: body.brandRu ?? product.brand,
        specs: JSON.stringify(specsValue),
        translatedAt: new Date(),
        searchTerms: buildSearchTerms({
          name: translatedName,
          sourceName: product.sourceName,
          brand: body.brandRu ?? product.brand,
          brandOriginal: product.brandOriginal,
          character: specsValue.character,
          productLine: specsValue.productLine,
        }),
      },
    });

    // Перевод — ещё один вариант источника (url = ""): админ видит его в
    // списке источников и может вернуться к переводу/EN-оригиналу.
    // Вариант один на товар, поэтому upsert, а не create.
    await db.productSource.upsert({
      where: { productId_source_url: { productId, source: "translation", url: "" } },
      create: {
        productId,
        source: "translation",
        url: "",
        status: "ok",
        error: null,
        name: translatedName,
        description: translatedDescription,
        photos: "[]",
        fetchedAt: new Date(),
      },
      update: {
        status: "ok",
        error: null,
        name: translatedName,
        description: translatedDescription,
        photos: "[]",
        fetchedAt: new Date(),
      },
    });

    return NextResponse.json(
      {
        translated: true,
        provider: body.provider ?? "unknown",
        warnings: body.warnings ?? [],
      },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    // В лог — только ошибка: тело запроса и cookie там не нужны.
    console.error("POST /api/products/[id]/translate:", error);
    return importerErrorResponse(error);
  }
}

/** specs хранится JSON-строкой; битый/пустой — пустой объект. */
function parseSpecsObject(specs: string): Record<string, unknown> {
  if (specs.trim() === "") return {};
  try {
    const parsed: unknown = JSON.parse(specs);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    return parsed as Record<string, unknown>;
  } catch {
    return {};
  }
}
