// GET /api/internal/catalog/products — список позиций каталога сайта для
// выпадающего выбора в заказах поставщику (HMAC, без cookie).

import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { internalError, readInternalBody } from "@/lib/internal-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(request: Request): Promise<NextResponse> {
  const authenticated = await readInternalBody(request);
  if (!authenticated.ok) return authenticated.response;

  try {
    const products = await db.product.findMany({
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        sourceName: true,
        sourceCodes: true,
        status: true,
      },
    });
    return NextResponse.json(
      { products },
      { headers: { "cache-control": "no-store" } },
    );
  } catch (error) {
    console.error("GET /api/internal/catalog/products:", error);
    return internalError(500, "INTERNAL_ERROR", "Внутренняя ошибка сервера");
  }
}
